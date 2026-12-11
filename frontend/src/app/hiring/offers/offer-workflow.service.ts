import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { firstValueFrom, Observable } from 'rxjs';
import saveAs from 'file-saver';
import { HiringLevel } from '../hiring.models';

export const statuses = [
  'Draft',
  'Offer Open',
  'Student Accepted',
  'Student Declined',
  'Offer Expired',
  'Offer Withdrawn',
  'Awaiting I-9',
  'Hiring Completed',
  'Ended'
];
export interface Terms {
  student: string;
  course: string;
  instructors: { name: string; email: string }[];
  level: string;
  level_id: number;
  classification: string;
  load: number;
  compensation: string;
  credit: boolean;
}
export interface Placement {
  assignment_group?: string;
  cleared_to_start?: boolean;
  pid?: number;
  overdue?: boolean;
  i9_stage?: string | null;
  covered_count?: number;
  first_work_on?: string | null;
  section2_due_on?: string | null;
  term_name?: string;
  term_i9_verified?: boolean;
  offer_updated?: boolean;
  server_time?: string;
  history_available?: boolean;
  id: number;
  user_id: number;
  course_site_id: number;
  revision: number;
  status: string;
  version: number;
  offer_id: number | null;
  deadline: string | null;
  ends_on: string | null;
  terms: Terms;
  actions: string[];
  receipts: {
    offer_id: number;
    version: number;
    decision: string;
    at: string | null;
    terms: Terms;
  }[];
  i9?: string;
  position_number?: string;
  epar?: string;
  notes?: string;
  hr_started_at?: string | null;
}
// The workflow status stays stable for filters and reports. Badges describe the
// outstanding section when this audience can see the current I-9 milestone.
const awaitingSections: Record<string, { label: string; caption: string }> = {
  'Invitation sent': {
    label: 'Awaiting I-9 (Section 1)',
    caption:
      'Invitation sent. The student must sign Section 1 before they are cleared to work.'
  },
  'Section 1 signed': {
    label: 'Awaiting I-9 (Section 2)',
    caption:
      'Section 1 signed. The student is cleared to work on their authorized start date. HR still needs to certify Section 2.'
  },
  'Needs review': {
    label: 'Awaiting I-9 (HR review)',
    caption: 'HR is reviewing the I-9 requirements for this appointment.'
  }
};
export function awaitingSection(
  row: Pick<Placement, 'status' | 'i9_stage'>
): { label: string; caption: string } | undefined {
  return row.status === 'Awaiting I-9' && row.i9_stage
    ? awaitingSections[row.i9_stage]
    : undefined;
}
export function hiringStatusLabel(
  row: Pick<Placement, 'status' | 'i9_stage'>
): string {
  return awaitingSection(row)?.label ?? row.status;
}
type HistoryTerms = Pick<
  Terms,
  'course' | 'level' | 'credit' | 'compensation' | 'load'
>;
export interface History {
  student: string;
  i9_stage: string | null;
  course: string;
  level: string;
  status: string;
  cleared_to_start: boolean;
  ends_on: string | null;
  events: {
    id: number;
    at: string;
    action: string;
    actor: string;
    previous: string;
    status: string;
    details: Record<string, unknown>;
  }[];
  versions: {
    id: number;
    version: number;
    issued_at: string;
    initial_deadline: string;
    deadline: string;
    issued_by?: number;
    terms: HistoryTerms;
    decision: string | null;
    decision_terms: HistoryTerms | null;
    decided_at: string | null;
  }[];
}
export interface ChangeCase {
  user_id: number;
  opened_at: string;
  changed_by: string | null;
  before_terms: Partial<Terms>;
  acknowledged_at?: string;
  resolved_at?: string;
  replacement_status: string | null;
  replacement_decided_at: string | null;
  id: number;
  assignment_id: number;
  assignment_revision: number;
  offer_id: number;
  case_revision: number;
  instruction: string;
  case_status: string;
  kind: string;
  owner_id: number | null;
  owner: string | null;
  outcome: string | null;
  evidence: string;
  reported_on: string;
  claim_due_on: string;
  follow_up_on: string | null;
  effective_on: string | null;
  last_working_on: string | null;
  overdue: boolean;
  replacement_id: number | null;
  terms: Terms;
  proposed_terms: Partial<Terms>;
  assignment_status: string;
  position_number: string;
  epar: string;
  hr_started_at: string | null;
}
export interface Queue {
  hr: boolean;
  lead: boolean;
  actor_id: number;
  items: ChangeCase[];
}
export interface HRWorkCounts {
  appointments: number;
  payroll_changes: number;
}
export interface RosterRow {
  i9_stage?: string | null;
  assignment_group: string;
  history_available?: boolean;
  cleared_to_start?: boolean;
  id: number;
  student: string;
  onyen: string;
  email: string;
  level: string;
  status: string;
  deadline: string | null;
  ends_on: string | null;
}
export interface Page<T> {
  items: T[];
  length: number;
}
export interface InstructorRoster extends Page<RosterRow> {
  workflow: true;
  has_open_deadline: boolean;
  has_end_date: boolean;
}
export interface Identity {
  id: number;
  name: string;
  email: string;
}
export type Level = HiringLevel & {
  course_credit: boolean;
};

const eastern = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'America/New_York',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23'
});
export function localMinute(instant: string, inclusive = false): string {
  return eastern
    .format(new Date(Date.parse(instant) - (inclusive ? 60000 : 0)))
    .replace(' ', 'T');
}
export function deadlineLabel(instant: string): string {
  return new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZoneName: 'short'
  }).format(new Date(Date.parse(instant) - 60000));
}
export function toInstant(value: string, inclusive = false): string {
  if (!value) throw new Error('Enter a date and time.');
  const target = Date.parse(value + 'Z');
  let millis = target;
  for (let i = 0; i < 3; i++)
    millis +=
      target - Date.parse(localMinute(new Date(millis).toISOString()) + 'Z');
  if (localMinute(new Date(millis).toISOString()) !== value)
    throw new Error('Choose a valid Eastern time.');
  return new Date(millis + (inclusive ? 60000 : 0)).toISOString();
}
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

export function message(error: unknown): string {
  if (error instanceof HttpErrorResponse) {
    const body: unknown = error.error;
    if (isRecord(body)) {
      const detail = body['detail'];
      if (typeof detail === 'string') return detail;
      if (Array.isArray(detail)) {
        const messages = detail.flatMap((entry: unknown) =>
          isRecord(entry) && typeof entry['msg'] === 'string'
            ? [entry['msg']]
            : []
        );
        if (messages.length) return messages.join('. ');
      }
      if (typeof body['message'] === 'string') return body['message'];
    }
    return 'Could not save. Reload and check the current record.';
  }
  return error instanceof Error
    ? error.message
    : 'Could not load hiring information.';
}
@Injectable({ providedIn: 'root' })
export class OfferWorkflowService {
  private http = inject(HttpClient);
  private base = '/api/hiring/';
  workCounts(termId: string): Observable<HRWorkCounts> {
    return this.http.get<HRWorkCounts>(
      this.base + 'hr/' + termId + '/work-counts'
    );
  }
  get<T>(
    path: string,
    params: Record<string, string | number> = {}
  ): Promise<T> {
    return firstValueFrom(this.http.get<T>(this.base + path, { params }));
  }
  write<T = { id: number; case_id?: number }>(
    method: string,
    path: string,
    body: object
  ): Promise<T> {
    return firstValueFrom(
      this.http.request<T>(method, this.base + path, { body })
    );
  }
  async csv(path: string, params: Record<string, string> = {}): Promise<void> {
    const file = await firstValueFrom(
      this.http.get(this.base + path, { params, responseType: 'blob' })
    );
    saveAs(file, 'hiring-assignments.csv');
  }
  async levels(): Promise<Level[]> {
    return (await this.get<Level[]>('level')).filter(
      (l) => l.is_active && l.catalog !== 'legacy'
    );
  }
}
