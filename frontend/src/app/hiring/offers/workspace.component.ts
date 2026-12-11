import {
  Component,
  Input,
  Output,
  EventEmitter,
  ViewChild,
  ElementRef,
  OnChanges,
  SimpleChanges,
  OnDestroy,
  input,
  inject
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatMenuModule } from '@angular/material/menu';
import { MatTooltipModule } from '@angular/material/tooltip';
import { openAssignmentHistory } from './assignment-history.component';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { RouterLink } from '@angular/router';
import { StudentOfferComponent } from './student-offer.component';
import { PlacementComponent } from './placement.component';
import {
  Placement,
  Level,
  Identity,
  InstructorRoster,
  awaitingSection,
  hiringStatusLabel,
  Queue,
  ChangeCase,
  OfferWorkflowService,
  statuses,
  deadlineLabel,
  message
} from './offer-workflow.service';
import { PublicProfile } from '../../profile/profile.service';
import {
  HiringAdminCourseOverview,
  HiringCourseOption
} from '../hiring.models';
type Mode = 'admin' | 'instructor' | 'student';

@Component({
  selector: 'hiring-workspace',
  imports: [
    CommonModule,
    FormsModule,
    MatButtonModule,
    MatIconModule,
    MatMenuModule,
    MatTooltipModule,
    RouterLink,
    StudentOfferComponent,
    PlacementComponent
  ],
  templateUrl: './workspace.component.html',
  styleUrls: ['./offers.css', './workspace.component.css']
})
export class WorkspaceComponent implements OnChanges, OnDestroy {
  @Input({ required: true }) mode!: Mode;
  @Input() termId = '';
  @Input() focusOffer = 0;
  @Input() siteId = 0;
  readonly courseOptions = input<HiringCourseOption[]>([]);
  @Input() defaultDeadline = '';
  @Input() title = '';
  @Input() showUnmatched = false;
  @Output() changed = new EventEmitter<void>();
  api = inject(OfferWorkflowService);
  http = inject(HttpClient);
  rows: Placement[] = [];
  roster?: InstructorRoster;
  emptyInstructorRoster = false;
  levels: Level[] = [];
  prefs: PublicProfile[] = [];
  reviews: HiringAdminCourseOverview['reviews'] = [];
  cases: ChangeCase[] = [];
  latestLevelChanges = new Map<number, ChangeCase>();
  err = '';
  loaded = false;
  busy = false;
  search = '';
  status = '';
  index = 0;
  size = 25;
  length = 0;
  openCount = 0;
  request = 0;
  readonly statusOptions = ['', ...statuses];
  private dialogs = inject(MatDialog);
  history(id: number) {
    openAssignmentHistory(this.dialogs, id);
  }
  label = deadlineLabel;
  draft = false;
  lookupDone = false;
  pid = '';
  first = '';
  last = '';
  email = '';
  user: Identity | null = null;
  query = '';
  users: PublicProfile[] = [];
  reviewId: number | null = null;
  replacement: number | null = null;
  levelId: number | null = null;
  key = '';
  selected = 0;
  queryId = 0;
  private expiryTimer?: ReturnType<typeof setTimeout>;
  ngOnDestroy() {
    this.request++;
    clearTimeout(this.expiryTimer);
  }
  scheduleExpiry(rows: Placement[]) {
    clearTimeout(this.expiryTimer);
    const delays = rows
      .filter((r) => r.status === 'Offer Open' && r.deadline && r.server_time)
      .map((r) => Date.parse(r.deadline!) - Date.parse(r.server_time!));
    if (delays.length)
      this.expiryTimer = setTimeout(
        () => void this.load(),
        Math.min(2147483647, Math.max(1, Math.min(...delays)))
      );
  }
  get emptyStudentTerm(): boolean {
    return this.mode === 'student' && !!this.termId && this.rows.length === 0;
  }
  ngOnChanges(changes: SimpleChanges) {
    if (changes['courseOptions'] && Object.keys(changes).length === 1) return;
    if (this.mode === 'student' && changes['termId']) {
      this.rows = [];
      this.loaded = false;
    }
    this.index = 0;
    this.selected = 0;
    this.draft = false;
    void this.load();
  }
  get visible() {
    return this.rows.filter(
      (r) =>
        (!this.status || r.status === this.status) &&
        (!this.selected || r.id === this.selected)
    );
  }
  readonly awaitingSection = awaitingSection;
  readonly statusLabel = hiringStatusLabel;
  assignmentGroups<T extends { assignment_group?: string }>(rows: T[]) {
    const groups: { label?: string; rows: T[] }[] = [];
    for (const row of rows) {
      let group = groups.at(-1);
      if (!group || group.label !== row.assignment_group) {
        group = { label: row.assignment_group, rows: [] };
        groups.push(group);
      }
      group.rows.push(row);
    }
    return groups;
  }
  async load() {
    const token = ++this.request;
    this.err = '';
    try {
      if (this.mode === 'admin') {
        const [data, levels, queue] = await Promise.all([
          this.api.get<
            HiringAdminCourseOverview & {
              workflow_assignments: Placement[];
            }
          >('admin/course/' + this.siteId),
          this.api.levels(),
          this.api.get<Queue>('hr/changes', {
            term_id: this.termId,
            status: ''
          })
        ]);
        if (token !== this.request) return;
        this.rows = data.workflow_assignments;
        this.prefs = data.instructor_preferences;
        this.reviews = data.reviews;
        this.levels = levels;
        this.cases = queue.items;
        this.latestLevelChanges.clear();
        for (const change of queue.items) {
          if (
            change.kind === 'Hiring level change' &&
            change.id >
              (this.latestLevelChanges.get(change.assignment_id)?.id ?? 0)
          ) {
            this.latestLevelChanges.set(change.assignment_id, change);
          }
        }
      } else if (this.mode === 'student') {
        const rows = await this.api.get<Placement[]>(
          'offers/mine',
          this.termId ? { term_id: this.termId } : {}
        );
        if (token !== this.request) return;
        this.rows = rows;
        this.openCount = rows.filter((r) => r.status === 'Offer Open').length;
        this.scheduleExpiry(rows);
      } else {
        const params = {
          status: this.status,
          filter: this.search,
          page: this.index,
          page_size: this.size
        };
        const data = await this.api.get<InstructorRoster>(
          'assignments/' + this.siteId,
          params
        );
        if (token !== this.request) return;
        this.length = data.length;
        this.roster = data;
        this.emptyInstructorRoster =
          !data.length && !params.filter && !params.status;
      }
      this.loaded = true;
    } catch (e) {
      if (token === this.request) this.err = message(e);
    }
  }
  async saved() {
    this.selected = 0;
    if (this.mode === 'admin') this.changed.emit();
    await this.load();
  }
  selectStatus(status: string): void {
    this.status = status;
    this.filter();
  }
  filter() {
    this.index = 0;
    this.selected = 0;
    if (this.mode !== 'admin') void this.load();
  }
  page(delta: number) {
    this.index += delta;
    void this.load();
  }
  downloadRoster() {
    void this.api
      .csv('assignments/' + this.siteId + '/csv', {
        status: this.status,
        filter: this.search
      })
      .catch((e) => (this.err = message(e)));
  }
  active(userId: number) {
    return this.rows.find(
      (r) =>
        r.user_id === userId &&
        [
          'Draft',
          'Offer Open',
          'Student Accepted',
          'Awaiting I-9',
          'Hiring Completed'
        ].includes(r.status)
    );
  }
  @ViewChild('draftEditor') private draftEditor?: ElementRef<HTMLDialogElement>;
  closeDraft() {
    this.draftEditor?.nativeElement.close();
    this.draft = false;
  }
  open(person?: PublicProfile) {
    if (person) {
      const active = this.active(person.id);
      if (active) {
        this.selected = active.id;
        this.status = '';
        this.draft = false;
        return;
      }
    }
    this.draft = true;
    if (this.draftEditor && !this.draftEditor.nativeElement.open)
      this.draftEditor.nativeElement.showModal();
    this.pid = '';
    this.first = '';
    this.last = '';
    this.email = '';
    this.query = '';
    this.users = [];
    this.lookupDone = false;
    this.key = crypto.randomUUID();
    this.err = '';
    this.replacement = null;
    this.user = person
      ? {
          id: person.id,
          name: person.first_name + ' ' + person.last_name,
          email: person.email
        }
      : null;
    this.applyPreference(this.user?.id);
    void this.loadCommitments();
  }
  async findUsers() {
    const id = ++this.queryId;
    if (this.query.trim().length < 2) {
      this.users = [];
      return;
    }
    try {
      const result = await firstValueFrom(
        this.http.get<PublicProfile[]>('/api/user', {
          params: { q: this.query }
        })
      );
      if (id === this.queryId) this.users = result;
    } catch (e) {
      this.err = message(e);
    }
  }
  async lookup() {
    this.err = '';
    const pid = this.pid;
    try {
      const u = await this.api.get<Identity | null>(
        'admin/student/' + pid + '/identity'
      );
      if (pid === this.pid) {
        this.user = u;
        this.applyPreference(u?.id);
        this.lookupDone = true;
        void this.loadCommitments();
      }
    } catch (e) {
      this.err = message(e);
    }
  }
  private applyPreference(userId?: number) {
    const review = this.reviews.find((item) => item.applicant_id === userId);
    this.reviewId = review?.id ?? null;
    this.levelId = review?.desired_level_id ?? review?.default_level_id ?? null;
  }
  pick(u: PublicProfile) {
    this.user = {
      id: u.id,
      name: u.first_name + ' ' + u.last_name,
      email: u.email
    };
    this.users = [];
    void this.loadCommitments();
    this.applyPreference(u.id);
  }
  commitments: Placement[] = [];
  async loadCommitments() {
    const id = this.user?.id;
    this.commitments = [];
    if (!id) return;
    try {
      const rows = await this.api.get<Placement[]>(
        'admin/' + this.termId + '/student/' + id + '/assignments'
      );
      if (this.user?.id === id) this.commitments = rows;
    } catch (e) {
      this.err = message(e);
    }
  }
  get replacements() {
    return this.cases.filter(
      (c) =>
        c.kind === 'Terms change' &&
        c.instruction === 'Authorized' &&
        !c.replacement_id &&
        c.user_id === this.user?.id
    );
  }
  async create() {
    if (this.busy) return;
    this.busy = true;
    this.err = '';
    try {
      await this.api.write('POST', 'assignment', {
        command_key: this.key,
        term_id: this.termId,
        course_site_id: this.siteId,
        level_id: this.levelId,
        application_review_id: this.reviewId,
        replacement_case_id: this.replacement,
        ...(this.user
          ? { user_id: this.user.id }
          : {
              manual_hire: {
                pid: Number(this.pid),
                first_name: this.first,
                last_name: this.last,
                email: this.email
              }
            })
      });
      this.closeDraft();
      await this.saved();
    } catch (e) {
      this.err = message(e);
    } finally {
      this.busy = false;
    }
  }
}
