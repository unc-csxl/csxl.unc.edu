import { ParamMap } from '@angular/router';

export const appointmentStatuses = [
  'Student Accepted',
  'Awaiting I-9',
  'Hiring Completed',
  'Ended'
];
export const i9Stages = [
  'Needs review',
  'Invitation sent',
  'Section 1 signed',
  'Section 2 certified',
  'Existing I-9 confirmed'
];
export const pageSizes = [25, 50, 100];
export const defaultFilters = {
  status: 'active',
  stage: '',
  instructor: '',
  course: '',
  scope: 'paid',
  missing: false
};
export type AppointmentFilters = typeof defaultFilters;
export type FilterKey = keyof AppointmentFilters;
export interface AppointmentQuery {
  filters: AppointmentFilters;
  search: string;
  index: number;
  size: number;
}
const defaults: AppointmentQuery = {
  filters: defaultFilters,
  search: '',
  index: 0,
  size: pageSizes[0]
};

export function readAppointmentQuery(
  params: ParamMap,
  canManageHr: boolean
): AppointmentQuery {
  const status = params.get('status') ?? '';
  const scope = params.get('scope') ?? '';
  const stage = params.get('stage') ?? '';
  const size = Number(params.get('page_size'));
  const page = Number(params.get('page'));
  const pageSize = pageSizes.includes(size) ? size : defaults.size;
  return {
    filters: {
      status:
        status === 'all'
          ? ''
          : appointmentStatuses.includes(status)
            ? status
            : defaultFilters.status,
      stage:
        canManageHr && scope !== 'credit' && i9Stages.includes(stage)
          ? stage
          : '',
      instructor: params.get('instructor') ?? '',
      course: params.get('course') ?? '',
      scope:
        scope === 'all' || scope === 'credit' ? scope : defaultFilters.scope,
      missing: scope !== 'credit' && params.get('missing') === 'true'
    },
    search: (params.get('search') ?? '').trim(),
    index:
      page > 0 &&
      Number.isSafeInteger(page) &&
      Number.isSafeInteger(page * pageSize)
        ? page - 1
        : 0,
    size: pageSize
  };
}

/** Null values remove default controls while preserving unrelated query parameters. */
export function appointmentParams(
  view: AppointmentQuery = defaults
): Record<string, string | number | null> {
  const f = view.filters;
  return {
    status: f.status === defaultFilters.status ? null : f.status || 'all',
    stage: f.scope !== 'credit' && f.stage ? f.stage : null,
    instructor: f.instructor || null,
    course: f.course || null,
    scope: f.scope === defaultFilters.scope ? null : f.scope,
    missing: f.scope !== 'credit' && f.missing ? 'true' : null,
    search: view.search.trim() || null,
    page: view.index ? view.index + 1 : null,
    page_size: view.size === defaults.size ? null : view.size
  };
}

export function sameFilters(
  a: AppointmentFilters,
  b: AppointmentFilters
): boolean {
  return (Object.keys(defaultFilters) as FilterKey[]).every(
    (key) => a[key] === b[key]
  );
}

export function sameAppointmentQuery(
  a: AppointmentQuery,
  b: AppointmentQuery
): boolean {
  return (
    a.index === b.index &&
    a.size === b.size &&
    a.search === b.search &&
    sameFilters(a.filters, b.filters)
  );
}
