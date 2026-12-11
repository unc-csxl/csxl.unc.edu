import { CommonModule } from '@angular/common';
import { Component, inject } from '@angular/core';
import {
  MAT_DIALOG_DATA,
  MatDialog,
  MatDialogModule
} from '@angular/material/dialog';
import { MatButtonModule } from '@angular/material/button';
import {
  History,
  OfferWorkflowService,
  deadlineLabel,
  hiringStatusLabel,
  message
} from './offer-workflow.service';

type Entry = History['events'][number];
const labels: Record<string, string> = {
  'Create Draft': 'Appointment drafted',
  'Edit Draft': 'Draft updated',
  Send: 'Offer opened',
  Reopen: 'Offer reopened',
  Extend: 'Response deadline extended',
  Expire: 'Offer expired',
  Withdraw: 'Offer withdrawn',
  Accept: 'Student accepted',
  Decline: 'Student declined',
  'Initiate I-9': 'I-9 invitation recorded',
  'Await term I-9': 'I-9 processing started',
  'Join shared I-9': 'Appointment linked to hiring paperwork',
  'Record Section 1 signed': 'Section 1 signed · cleared to start work',
  'Record Section 2 certified': 'Section 2 certified',
  'Confirm existing I-9': 'Existing I-9 confirmed',
  'Verify term I-9': 'I-9 verified',
  'Update I-9 dates': 'I-9 dates updated',
  'Complete from term I-9': 'Hiring completed',
  'Record HR start': 'HR processing started',
  'Complete paid hiring': 'Hiring completed',
  'Change Hiring Level': 'Hiring level changed',
  'Reassign Course': 'Course reassigned',
  'Edit onboarding': 'Onboarding details updated',
  'Finalize credit': 'Course enrollment confirmed',
  'Report resignation': 'Resignation reported',
  'Authorize end': 'Appointment end authorized',
  'Report change': 'Change reported',
  'Mark as Processed': 'Payroll change processed',
  'Acknowledge course change': 'HR acknowledged the course change',
  Claim: 'HR processing claimed',
  'Take over': 'HR reviewer changed',
  Resolve: 'Payroll case resolved',
  'Set follow-up': 'Follow-up scheduled',
  'Withdraw request': 'Request withdrawn',
  'Correct case': 'Payroll case corrected'
};
const dayFormat = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York',
  weekday: 'short',
  month: 'short',
  day: 'numeric',
  year: 'numeric'
});
const timeFormat = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York',
  hour: 'numeric',
  minute: '2-digit',
  timeZoneName: 'short'
});
const dateOnly = new Intl.DateTimeFormat('en-US', {
  timeZone: 'UTC',
  month: 'short',
  day: 'numeric',
  year: 'numeric'
});
export function openAssignmentHistory(dialog: MatDialog, id: number): void {
  dialog.open(AssignmentHistoryComponent, {
    data: id,
    width: '640px',
    maxWidth: 'calc(100vw - 24px)',
    maxHeight: '88dvh',
    ariaLabel: 'Assignment history',
    autoFocus: 'first-heading',
    restoreFocus: true
  });
}

@Component({
  selector: 'hiring-assignment-history',
  imports: [CommonModule, MatDialogModule, MatButtonModule],
  templateUrl: './assignment-history.component.html',
  styleUrls: ['./status-badges.css', './assignment-history.component.css']
})
export class AssignmentHistoryComponent {
  private api = inject(OfferWorkflowService);
  private id = inject<number>(MAT_DIALOG_DATA);
  history?: History;
  error = '';
  groups: {
    day: string;
    entries: { event: Entry; title: string; time: string; facts: string[] }[];
  }[] = [];
  deadline = deadlineLabel;
  readonly statusLabel = hiringStatusLabel;
  constructor() {
    void this.load();
  }
  async load() {
    this.error = '';
    try {
      this.history = await this.api.get<History>(
        'assignment/' + this.id + '/history'
      );
      this.groups = [];
      for (const event of [...this.history.events].reverse()) {
        const instant = new Date(event.at);
        const day = dayFormat.format(instant);
        let group = this.groups.at(-1);
        if (!group || group.day !== day) {
          group = { day, entries: [] };
          this.groups.push(group);
        }
        group.entries.push({
          event,
          title: labels[event.action] ?? event.action,
          time: timeFormat.format(instant),
          facts: this.facts(event)
        });
      }
    } catch (e) {
      this.error = message(e);
    }
  }
  private facts(event: Entry) {
    const d = event.details;
    const facts: string[] = [];
    for (const field of ['course', 'level']) {
      const before = d['previous_' + field];
      const after = d['new_' + field];
      if (typeof before === 'string' && typeof after === 'string')
        facts.push(before + ' → ' + after);
    }
    if (typeof d['deadline'] === 'string')
      facts.push('Respond by ' + deadlineLabel(d['deadline']));
    for (const [field, label] of Object.entries({
      effective_on: 'Effective',
      last_working_on: 'Last working day',
      follow_up_on: 'Follow-up',
      first_work_on: 'First paid workday',
      section2_due_on: 'Section 2 due'
    })) {
      const value = d[field];
      if (typeof value === 'string')
        facts.push(
          label + ' · ' + dateOnly.format(new Date(value + 'T12:00:00Z'))
        );
    }
    for (const [key, label] of Object.entries({
      position_number: 'Position number',
      epar: 'ePAR',
      notes: 'HR notes',
      evidence: 'Reference',
      note: 'Processing note',
      outcome: 'Outcome',
      confirmation: 'Confirmation'
    })) {
      if (typeof d[key] === 'string' && d[key])
        facts.push(label + ' · ' + d[key]);
    }
    return facts;
  }
}
