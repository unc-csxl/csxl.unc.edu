import { HttpErrorResponse } from '@angular/common/http';
import { isPermissionDenied } from '../../navigation/http-request.interceptor';
import { ApplicationFormField, FormFieldType } from './application-forms';

export interface SaveIssue {
  field?: ApplicationFormField['name'];
  label?: string;
  message: string;
  detail?: string;
}

export interface ApplicationSaveError {
  title: string;
  guidance: string;
  issues: SaveIssue[];
  recovery?: 'sign-in' | 'check-saved' | 'network';
  status?: number;
  diagnostics?: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function numberMessage(field: ApplicationFormField): string {
  if (field.name === 'academic_hours')
    return 'Enter a number for Academic Hours.';
  return field.name === 'comp_gpa'
    ? 'Enter your COMP GPA as a number.'
    : 'Enter your overall GPA as a number.';
}

export function validationIssue(field: ApplicationFormField): SaveIssue {
  let message = 'Enter an answer.';
  if (field.name === 'preferred_sections')
    message = 'Choose a section or select “No applicable courses”.';
  else if (field.name === 'intro_video_url')
    message = 'Enter the full video link, starting with https:// or http://.';
  else if (field.fieldType === FormFieldType.NUMBER)
    message = numberMessage(field);
  else if (field.fieldType === FormFieldType.DROP_DOWN)
    message = 'Choose an option.';
  else if (field.name === 'advisor')
    message = 'Enter your advisor’s name or “Not assigned yet”.';
  return { field: field.name, label: field.title, message };
}

function responseIssues(
  body: unknown,
  fields: ApplicationFormField[]
): SaveIssue[] {
  if (!isRecord(body)) return [];
  const detail = body['detail'];
  if (!Array.isArray(detail)) {
    const message = typeof detail === 'string' ? detail : body['message'];
    return typeof message === 'string' && message.trim() ? [{ message }] : [];
  }
  return detail.flatMap((entry: unknown) => {
    if (!isRecord(entry) || typeof entry['msg'] !== 'string') return [];
    const loc = entry['loc'];
    const name: unknown =
      Array.isArray(loc) && loc[0] === 'body' ? loc[1] : undefined;
    const field = fields.find((f) => f.name === name);
    let label =
      field?.title ??
      (typeof name === 'string' ? name.replaceAll('_', ' ') : undefined);
    if (
      name === 'preferred_sections' &&
      Array.isArray(loc) &&
      typeof loc[2] === 'number'
    )
      label += ' (choice ' + (loc[2] + 1) + ')';
    const reason = entry['msg'];
    const message =
      field?.fieldType === FormFieldType.NUMBER &&
      /^(float|int)_(parsing|type|from_float)$|^finite_number$/.test(
        String(entry['type'])
      )
        ? numberMessage(field)
        : reason;
    return [
      {
        field: field?.name,
        label,
        message,
        detail: message === reason ? undefined : reason
      }
    ];
  });
}

/** Copy only diagnostic metadata. Responses can contain a student's submitted answers. */
export function applicationSaveError(
  error: unknown,
  fields: ApplicationFormField[]
): ApplicationSaveError {
  const result: ApplicationSaveError = {
    title: 'CSXL couldn’t confirm your save',
    guidance:
      'Keep this tab open. Check your saved application before trying again.',
    recovery: 'check-saved',
    issues: []
  };
  const time = new Date().toISOString();
  if (!(error instanceof HttpErrorResponse))
    return { ...result, diagnostics: 'Time (UTC): ' + time };
  const { status } = error;
  const issues = responseIssues(error.error, fields);
  const reference =
    error.headers.get('X-Request-ID') || error.headers.get('X-Correlation-ID');
  const diagnostics = [
    'TA application save',
    'Time (UTC): ' + time,
    status ? 'HTTP ' + status : 'No HTTP response',
    ...(reference ? ['Request reference: ' + reference] : [])
  ].join('\n');
  const context = { issues, status, diagnostics };
  switch (status) {
    case 0:
      return {
        ...result,
        ...context,
        title: 'Connection to CSXL interrupted',
        guidance:
          'Check your internet connection. Keep this tab open while you check your saved application.'
      };
    case 401:
      return {
        ...context,
        title: 'Sign in again to save',
        guidance:
          'Keep this tab open. After signing in, return here and save again.',
        recovery: 'sign-in'
      };
    case 403:
      if (isPermissionDenied(error))
        return {
          ...context,
          title: 'Access to save this application was denied',
          guidance:
            'Check that you’re signed in with the account that owns this application.'
        };
      if (
        issues.some((issue) => !/^forbidden[.!]?$/i.test(issue.message.trim()))
      )
        return {
          ...context,
          title: 'The server declined this save',
          guidance: 'Your entries are still on this page.'
        };
      return {
        ...context,
        title: 'Your save request was blocked',
        guidance:
          'The campus network may be blocking this request. Connect to eduroam or the UNC VPN, then try saving again in this tab.',
        recovery: 'network'
      };
    case 422:
      return {
        ...context,
        title: 'Check your answers to save',
        guidance: issues.length
          ? 'Your entries are still here. Correct the affected answers and save again.'
          : 'Your entries are still here. Copy the error details for support if this keeps happening.'
      };
    default:
      return { ...result, ...context };
  }
}
