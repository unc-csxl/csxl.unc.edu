import {
  Component,
  ElementRef,
  Input,
  OnChanges,
  OnDestroy,
  QueryList,
  TemplateRef,
  ViewChild,
  ViewChildren,
  inject
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatPaginatorModule, PageEvent } from '@angular/material/paginator';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatChipsModule } from '@angular/material/chips';
import { MatDialog, MatDialogModule } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { PlacementComponent } from './placement.component';
import {
  OfferWorkflowService,
  Page,
  Placement,
  message
} from './offer-workflow.service';

type PayrollField = 'position_number' | 'epar';
type BatchI9Action = 'Initiate I-9' | 'Confirm existing I-9';
export interface PayrollDraft {
  revision: number;
  command_key: string;
  fields: Partial<Record<PayrollField, string>>;
  error?: string;
}
const defaultFilters = {
  status: 'active',
  stage: '',
  course: '',
  instructor: '',
  scope: 'paid',
  missing: false
};
type FilterKey = keyof typeof defaultFilters;

interface Facets {
  courses: string[];
  instructors: { value: string; name: string }[];
}
interface Appointments extends Page<Placement> {
  total: number;
  can_manage_hr: boolean;
}
interface SaveResult {
  id: number;
  error?: string;
}

@Component({
  selector: 'hiring-hr-appointments',
  imports: [
    FormsModule,
    MatButtonModule,
    MatPaginatorModule,
    MatFormFieldModule,
    MatInputModule,
    MatCheckboxModule,
    MatChipsModule,
    MatDialogModule,
    MatIconModule,
    PlacementComponent
  ],
  templateUrl: './hr-appointments.component.html',
  styleUrls: ['./offers.css', './hr-appointments.component.css']
})
export class HrAppointmentsComponent implements OnChanges, OnDestroy {
  @Input({ required: true }) termId = '';
  @ViewChild('preview') preview!: ElementRef<HTMLDialogElement>;
  @ViewChildren(PlacementComponent) components!: QueryList<PlacementComponent>;
  private api = inject(OfferWorkflowService);
  private dialog = inject(MatDialog);
  private generation = 0;
  private timer?: ReturnType<typeof setTimeout>;
  rows: Placement[] = [];
  facets: Facets = { courses: [], instructors: [] };
  search = '';
  filters = { ...defaultFilters };
  draftFilters = { ...defaultFilters };
  readonly paidAndCredit = 'Paid and COMP 227 credit';
  readonly creditOnly = 'COMP 227 credit only';
  readonly missingPayrollLabel = 'Missing position number or ePAR';
  readonly stages = [
    'Needs review',
    'Invitation sent',
    'Section 1 signed',
    'Section 2 certified',
    'Existing I-9 confirmed'
  ];
  index = 0;
  size = 25;
  length = 0;
  total = 0;
  manage = false;
  loaded = false;
  busy = false;
  error = '';
  notice = '';
  drafts = new Map<number, PayrollDraft>();
  selected = new Map<number, Placement>();
  batchAction: BatchI9Action = 'Initiate I-9';
  batchStudents: Placement[] = [];
  confirmedExisting = false;
  skipped = 0;
  covered = 0;
  private batchKeys = new Map<string, string>();

  ngOnChanges() {
    clearTimeout(this.timer);
    this.search = '';
    this.filters = { ...defaultFilters };
    this.index = 0;
    this.loaded = false;
    this.manage = false;
    this.rows = [];
    this.notice = '';
    this.drafts.clear();
    this.selected.clear();
    this.batchKeys.clear();
    this.batchStudents = [];
    this.preview?.nativeElement.close();
    const term = this.termId;
    this.facets = { courses: [], instructors: [] };
    void this.api
      .get<Facets>('hr/appointment-filters/' + term)
      .then((data) => {
        if (term === this.termId) this.facets = data;
      })
      .catch((e) => {
        if (term === this.termId) this.error = message(e);
      });
    void this.load();
  }
  ngOnDestroy() {
    this.generation++;
    clearTimeout(this.timer);
  }
  private params() {
    return {
      filter: this.search.trim(),
      ...this.filters,
      missing: String(this.filters.missing)
    };
  }
  get activeFilters() {
    const f = this.filters;
    const labels: Record<FilterKey, string> = {
      status: f.status || 'All statuses',
      stage: f.stage,
      instructor:
        this.facets.instructors.find((i) => i.value === f.instructor)?.name ??
        f.instructor,
      course: f.course,
      scope: f.scope === 'credit' ? this.creditOnly : this.paidAndCredit,
      missing: this.missingPayrollLabel
    };
    return (Object.keys(labels) as FilterKey[])
      .filter((key) => f[key] !== defaultFilters[key])
      .map((key) => ({ key, label: labels[key] }));
  }
  openFilters(editor: TemplateRef<unknown>) {
    this.draftFilters = { ...this.filters };
    const term = this.termId;
    this.dialog
      .open(editor, {
        ariaLabel: 'Filter appointments',
        width: '540px',
        maxWidth: 'calc(100vw - 24px)',
        maxHeight: '90dvh',
        autoFocus: 'first-heading'
      })
      .afterClosed()
      .subscribe((apply) => {
        if (!apply || term !== this.termId) return;
        this.filters = { ...this.draftFilters };
        if (this.filters.scope === 'credit') {
          this.filters.stage = '';
          this.filters.missing = false;
        }
        this.filter();
      });
  }
  resetDraftFilters() {
    this.draftFilters = { ...defaultFilters };
  }
  removeFilter(key: FilterKey) {
    this.filters = { ...this.filters, [key]: defaultFilters[key] };
    this.filter();
  }
  async load() {
    const token = ++this.generation;
    try {
      const data = await this.api.get<Appointments>('summary/' + this.termId, {
        ...this.params(),
        page: this.index,
        page_size: this.size
      });
      if (token !== this.generation) return;
      if (this.index > 0 && this.index * this.size >= data.length) {
        this.index = Math.max(0, Math.ceil(data.length / this.size) - 1);
        await this.load();
        return;
      }
      this.rows = data.items;
      for (const row of this.rows)
        if (this.selected.has(row.id)) {
          if (row.actions.length) this.selected.set(row.id, row);
          else this.selected.delete(row.id);
        }
      this.length = data.length;
      this.total = data.total;
      this.manage = data.can_manage_hr;
      this.loaded = true;
      this.error = '';
    } catch (e) {
      if (token === this.generation) this.error = message(e);
    }
  }
  filter(debounce = false) {
    this.index = 0;
    this.selected.clear();
    this.notice = '';
    this.generation++;
    clearTimeout(this.timer);
    if (debounce) this.timer = setTimeout(() => void this.load(), 180);
    else void this.load();
  }
  page(e: PageEvent) {
    this.index = e.pageIndex;
    this.size = e.pageSize;
    void this.load();
  }
  async download() {
    try {
      await this.api.csv('summary/' + this.termId + '/csv', this.params());
    } catch (e) {
      this.error = message(e);
    }
  }
  change(row: Placement, edit: { field: PayrollField; value: string }) {
    const draft =
      this.drafts.get(row.id) ??
      ({
        revision: row.revision,
        command_key: crypto.randomUUID(),
        fields: {}
      } as PayrollDraft);
    if (edit.value === (row[edit.field] ?? '')) delete draft.fields[edit.field];
    else draft.fields[edit.field] = edit.value;
    draft.command_key = crypto.randomUUID();
    if (Object.keys(draft.fields).length) this.drafts.set(row.id, draft);
    else this.drafts.delete(row.id);
    this.notice = '';
  }
  retry(row: Placement) {
    const draft = this.drafts.get(row.id);
    if (draft) {
      draft.revision = row.revision;
      draft.command_key = crypto.randomUUID();
      delete draft.error;
    }
  }
  get selectable() {
    return this.rows.filter((r) => !!r.actions.length && !r.terms.credit);
  }
  get selectedStudents() {
    return new Set([...this.selected.values()].map((r) => r.user_id)).size;
  }
  get someSelected() {
    return this.selectable.some((r) => this.selected.has(r.id));
  }
  get allSelected() {
    return (
      !!this.selectable.length &&
      this.selectable.every((r) => this.selected.has(r.id))
    );
  }
  toggle(r: Placement) {
    if (this.selected.has(r.id)) this.selected.delete(r.id);
    else this.selected.set(r.id, r);
  }
  togglePage() {
    const remove = this.allSelected;
    for (const r of this.selectable)
      if (remove) this.selected.delete(r.id);
      else this.selected.set(r.id, r);
  }
  async save() {
    if (this.busy || !this.drafts.size) return;
    this.busy = true;
    this.error = '';
    const term = this.termId;
    const edits = [...this.drafts].map(([id, d]) => ({
      id,
      revision: d.revision,
      command_key: d.command_key,
      ...d.fields
    }));
    try {
      const results = await this.api.write<SaveResult[]>(
        'POST',
        'hr/' + term + '/payroll-edits',
        edits
      );
      if (term !== this.termId) return;
      let saved = 0;
      for (const r of results) {
        if (r.error) this.drafts.get(r.id)!.error = r.error;
        else {
          this.drafts.delete(r.id);
          saved++;
        }
      }
      this.notice =
        'Saved ' +
        saved +
        ' of ' +
        edits.length +
        ' appointments.' +
        (saved < edits.length ? ' Review the remaining edits.' : '');
      await this.load();
    } catch (e) {
      if (term === this.termId) this.error = message(e);
    } finally {
      this.busy = false;
    }
  }
  prepareI9(action: BatchI9Action): void {
    const eligible = new Map<number, Placement>();
    for (const row of this.selected.values()) {
      if (row.actions.includes(action) && !eligible.has(row.user_id))
        eligible.set(row.user_id, row);
    }
    this.batchAction = action;
    this.confirmedExisting = action === 'Confirm existing I-9';
    this.batchStudents = [...eligible.values()];
    this.skipped = this.selectedStudents - eligible.size;
    this.covered = this.batchStudents.reduce(
      (n, r) => n + (r.covered_count ?? 1),
      0
    );
    this.error = '';
    this.preview.nativeElement.showModal();
  }
  async submitI9(): Promise<void> {
    const existing = this.batchAction === 'Confirm existing I-9';
    if (
      this.busy ||
      !this.batchStudents.length ||
      (existing && !this.confirmedExisting)
    )
      return;
    this.busy = true;
    const term = this.termId;
    const students = this.batchStudents;
    const items = students.map((r) => {
      const version = [this.batchAction, r.id, r.revision, r.offer_id].join(
        '/'
      );
      const key = this.batchKeys.get(version) ?? crypto.randomUUID();
      this.batchKeys.set(version, key);
      return {
        id: r.id,
        revision: r.revision,
        offer_id: r.offer_id,
        command_key: key,
        ...(existing ? { confirmed: this.confirmedExisting } : {})
      };
    });
    try {
      const results = await this.api.write<SaveResult[]>(
        'POST',
        'hr/' +
          term +
          (existing ? '/existing-i9-confirmations' : '/invitations'),
        items
      );
      if (term !== this.termId) return;
      const errors = results.filter((r) => r.error);
      const count = items.length - errors.length;
      this.notice =
        (existing
          ? 'Confirmed existing I-9 records for '
          : 'Recorded invitations for ') +
        count +
        (count === 1 ? ' student.' : ' students.');
      const failed = new Set(errors.map((result) => result.id));
      this.selected = new Map(
        students.filter((row) => failed.has(row.id)).map((row) => [row.id, row])
      );
      this.batchKeys.clear();
      this.preview.nativeElement.close();
      await this.load();
      if (errors.length && term === this.termId)
        this.error = errors
          .map(
            (e) =>
              (students.find((r) => r.id === e.id)?.terms.student ?? e.id) +
              ' — ' +
              e.error
          )
          .join(' ');
    } catch (e) {
      if (term === this.termId) this.error = message(e);
    } finally {
      this.busy = false;
    }
  }
  async saved(next?: { action: string; user: number }) {
    this.selected.clear();
    await this.load();
    if (next) {
      const eligible = (r: Placement) =>
        r.user_id !== next.user && r.actions.includes(next.action);
      while (
        !this.rows.some(eligible) &&
        (this.index + 1) * this.size < this.length &&
        !this.error
      ) {
        this.index++;
        await this.load();
      }
      const target = this.rows.find(eligible);
      if (target)
        setTimeout(() =>
          this.components
            .find((c) => c.row.id === target.id)
            ?.select(next.action)
        );
      else
        this.notice = 'No more students on the remaining pages need this step.';
    }
  }
}
