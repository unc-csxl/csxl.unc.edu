import {
  Component,
  Input,
  Output,
  EventEmitter,
  ViewChild,
  ElementRef,
  input,
  signal,
  inject
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import type { PayrollDraft } from './hr-appointments.component';
import { MatDialog } from '@angular/material/dialog';
import { openAssignmentHistory } from './assignment-history.component';
import { MatMenuModule } from '@angular/material/menu';
import { MatIconModule } from '@angular/material/icon';
import { MatSnackBar } from '@angular/material/snack-bar';
import { HiringCourseOption } from '../hiring.models';
import {
  Placement,
  ChangeCase,
  Level,
  OfferWorkflowService,
  localMinute,
  toInstant,
  deadlineLabel,
  hiringStatusLabel,
  message
} from './offer-workflow.service';

// Match the hiring service's weekday calculation using calendar dates in UTC.
function defaultSection2Deadline(firstWork: string): string {
  if (!firstWork) return '';
  const due = new Date(firstWork + 'T00:00:00Z');
  if (Number.isNaN(due.getTime())) return '';
  let weekdays = 0;
  while (weekdays < 3) {
    due.setUTCDate(due.getUTCDate() + 1);
    const day = due.getUTCDay();
    if (day !== 0 && day !== 6) weekdays++;
  }
  return due.toISOString().slice(0, 10);
}

@Component({
  selector: 'hiring-placement, tbody[hiringPlacement]',
  host: {
    '[attr.data-id]': 'row.id',
    '[class.placement-row]': 'true',
    '[class.hr-row]': "audience==='hr'"
  },
  imports: [
    CommonModule,
    FormsModule,
    MatButtonModule,
    MatCardModule,
    MatIconModule,
    MatMenuModule
  ],
  templateUrl: './placement.component.html',
  styleUrls: ['./offers.css', './placement.component.css']
})
export class PlacementComponent {
  @Input({ required: true }) row!: Placement;
  @Input() audience: 'admin' | 'hr' = 'hr';
  @Input() termId = '';
  @ViewChild('editor') editor?: ElementRef<HTMLDialogElement>;
  @Input() defaultDeadline = '';
  @Input() levels: Level[] = [];
  readonly courseOptions = input<HiringCourseOption[]>([]);
  readonly destinationSiteId = signal<number | null>(null);
  @Input() levelChange?: ChangeCase;
  @Output() saved = new EventEmitter<void>();
  @Input() manage = false;
  @Input() selected = false;
  @Input() locked = false;
  @Input() payroll?: PayrollDraft;
  @Output() toggled = new EventEmitter<void>();
  @Output() edited = new EventEmitter<{
    field: 'position_number' | 'epar';
    value: string;
  }>();
  @Output() retryEdit = new EventEmitter<void>();
  @Output() saveEdits = new EventEmitter<void>();
  @Output() nextStudent = new EventEmitter<{ action: string; user: number }>();
  details = false;
  firstWork = '';
  sectionDue = '';
  loadingDates = false;
  readonly payrollFields = ['position_number', 'epar'] as const;
  readonly stageActions = [
    'Initiate I-9',
    'Confirm existing I-9',
    'Record Section 1 signed',
    'Record Section 2 certified',
    'Update I-9 dates'
  ];
  get milestoneActions() {
    return this.row.actions.filter((a) => this.stageActions.includes(a));
  }
  private api = inject(OfferWorkflowService);
  label = deadlineLabel;
  readonly statusLabel = hiringStatusLabel;
  choice = '';
  deadline = '';
  levelId = 0;
  confirmed = false;
  evidence = '';
  date = '';
  reported = '';
  started = '';
  position = '';
  epar = '';
  notes = '';
  private dialogs = inject(MatDialog);
  private snackBar = inject(MatSnackBar);
  error = '';
  busy = false;
  key = '';
  readonly labels: Record<string, string> = {
    'Initiate I-9': 'Record invitation sent',
    'Complete paid hiring': 'Mark student as hired?',
    'Edit Draft': 'Edit assignment',
    'Delete Draft': 'Delete draft',
    Send: 'Send offer',
    Extend: 'Extend deadline',
    Withdraw: 'Withdraw offer',
    Reopen: 'Reopen offer'
  };
  get remainingActions() {
    return this.audience === 'hr'
      ? this.row.actions.filter(
          (a) => !this.stageActions.includes(a) && a !== 'Complete paid hiring'
        )
      : this.row.actions;
  }
  actionLabel(action: string) {
    return this.labels[action] ?? action;
  }
  dismiss() {
    this.choice = '';
    this.error = '';
  }
  close() {
    this.editor?.nativeElement.close();
    this.dismiss();
  }
  private openDialog() {
    if (this.editor && !this.editor.nativeElement.open)
      this.editor.nativeElement.showModal();
  }
  get needsTerms() {
    return (
      this.choice === 'Edit Draft' || this.choice === 'Change Hiring Level'
    );
  }
  get availableLevels() {
    if (
      this.choice !== 'Change Hiring Level' ||
      this.row.status === 'Offer Open'
    )
      return this.levels;
    return this.levels.filter(
      (level) => level.course_credit === this.row.terms.credit
    );
  }
  get needsDeadline() {
    return ['Send', 'Reopen', 'Extend'].includes(this.choice);
  }
  get hireNeedsVerification() {
    return (
      this.choice === 'Complete paid hiring' &&
      (!this.row.i9_stage?.trim() ||
        !this.row.actions.includes('Complete paid hiring'))
    );
  }
  get submitLabel() {
    if (this.choice === 'Complete paid hiring') return 'Confirm Student Hired';
    if (this.choice === 'Change Hiring Level') return 'Save Change';
    if (this.choice === 'Reassign Course') return 'Reassign course';
    const label = this.actionLabel(this.choice);
    return label.startsWith('Confirm ') ? label : 'Confirm ' + label;
  }
  get confirmation() {
    return (
      {
        Reopen: 'I confirm the position is still available.',
        'Confirm existing I-9':
          'I confirmed a current UNC I-9 covers this continuous employment.',
        'Record Section 1 signed':
          'I confirmed the employee signed Section 1 in the UNC I-9 system.',
        'Record Section 2 certified':
          'I confirmed an authorized preparer certified Section 2 in the UNC I-9 system.',
        'Finalize credit': 'The credit coordinator confirmed enrollment.',
        'Report resignation': this.row.terms.credit
          ? 'The credit coordinator confirmed the enrollment change.'
          : ''
      } as Record<string, string>
    )[this.choice];
  }
  get showsI9Dates() {
    return (
      this.stageActions.includes(this.choice) &&
      this.choice !== 'Confirm existing I-9'
    );
  }
  setI9Dates(firstWork?: string | null, deadline?: string | null) {
    this.firstWork = firstWork ?? '';
    this.sectionDue = deadline || defaultSection2Deadline(this.firstWork);
  }
  select(choice: string) {
    this.choice = choice;
    this.error = '';
    this.confirmed =
      this.manage && this.stageActions.includes(choice) && !!this.confirmation;
    this.evidence = '';
    this.date = '';
    this.setI9Dates(this.row.first_work_on, this.row.section2_due_on);
    this.reported = '';
    this.key = crypto.randomUUID();
    this.levelId = this.row.terms.level_id;
    this.destinationSiteId.set(null);
    this.deadline = this.defaultDeadline
      ? localMinute(this.defaultDeadline, true)
      : '';
    this.position = this.row.position_number ?? '';
    this.epar = this.row.epar ?? '';
    this.notes = this.row.notes ?? '';
    this.loadingDates =
      this.manage && this.showsI9Dates && !this.firstWork && !this.sectionDue;
    this.openDialog();
    if (this.loadingDates) void this.prefillDates(this.key);
  }
  private async prefillDates(key: string) {
    try {
      const dates = await this.api.get<
        Pick<Placement, 'first_work_on' | 'section2_due_on'>
      >('hr/' + this.termId + '/i9-date-defaults');
      if (key === this.key && this.choice) {
        this.setI9Dates(dates.first_work_on, dates.section2_due_on);
      }
    } catch {
      if (key === this.key && this.choice)
        this.error =
          'The last-used dates could not be loaded. You can enter the dates for this appointment.';
    } finally {
      if (key === this.key) this.loadingDates = false;
    }
  }
  showHistory() {
    openAssignmentHistory(this.dialogs, this.row.id);
  }
  async submit(next = false) {
    if (this.busy || this.loadingDates || this.hireNeedsVerification) return;
    this.busy = true;
    this.error = '';
    try {
      const r = this.row,
        a = this.choice,
        path = 'assignment/' + r.id;
      const guard = { revision: r.revision, command_key: this.key };
      const terms = { level_id: this.levelId };
      const workdayChanged =
        !!this.firstWork && this.firstWork !== r.first_work_on;
      const defaultDue = defaultSection2Deadline(this.firstWork);
      const deadline = this.sectionDue || defaultDue;
      const dueWithoutOverride = workdayChanged
        ? defaultDue
        : (r.section2_due_on ?? '');
      if (a === 'Edit Draft')
        await this.api.write('PATCH', path + '/draft', { ...guard, ...terms });
      else if (a === 'Delete Draft')
        await this.api.write(
          'DELETE',
          path + '?revision=' + r.revision + '&command_key=' + this.key,
          {}
        );
      else if (a === 'Edit onboarding')
        await this.api.write('PATCH', path + '/onboarding', {
          ...guard,
          position_number: this.position,
          epar: this.epar,
          notes: this.notes
        });
      else
        await this.api.write('POST', path + '/actions', {
          ...guard,
          offer_id: r.offer_id,
          action: a,
          confirmed: this.confirmed,
          ...(this.showsI9Dates && workdayChanged
            ? { first_work_on: this.firstWork }
            : {}),
          ...(this.showsI9Dates &&
          this.firstWork &&
          deadline !== dueWithoutOverride
            ? { section2_due_on: deadline === defaultDue ? null : deadline }
            : {}),
          ...(this.needsDeadline
            ? { deadline: toInstant(this.deadline, true) }
            : {}),
          ...(this.needsTerms ? { terms } : {}),
          ...(a === 'Reassign Course'
            ? { course_site_id: this.destinationSiteId() }
            : {}),
          ...(this.evidence.trim() ? { evidence: this.evidence } : {}),
          ...(this.reported ? { reported_on: this.reported } : {}),
          ...(this.date ? { last_working_on: this.date } : {}),
          ...(a === 'Record HR start'
            ? { occurred_at: toInstant(this.started) }
            : {})
        });
      if (a === 'Reassign Course') {
        const destination = this.courseOptions().find(
          (site) => site.id === this.destinationSiteId()
        );
        this.snackBar.open(
          destination
            ? `${r.terms.student} reassigned to ${destination.label}.`
            : 'Course reassigned.',
          'Dismiss',
          { duration: 5000 }
        );
      }
      this.close();
      if (next) this.nextStudent.emit({ action: a, user: r.user_id });
      else this.saved.emit();
    } catch (e) {
      this.error = message(e);
    } finally {
      this.busy = false;
    }
  }
}
