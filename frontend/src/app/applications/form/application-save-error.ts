import { HttpErrorResponse } from '@angular/common/http';
import { isPermissionDenied } from '../../navigation/http-request.interceptor';
import { ApplicationFormField } from './application-forms';

interface SaveIssue {
  field?: string;
  message: string;
}

export interface ApplicationSaveError {
  title: string;
  guidance: string;
  issues?: SaveIssue[];
  status?: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function fieldLabel(
  loc: unknown,
  fields: ApplicationFormField[]
): string | undefined {
  if (!Array.isArray(loc) || loc[0] !== 'body') return undefined;
  const [, name, index] = loc;
  if (typeof name !== 'string') return undefined;
  const key = name === 'preferred_sections' ? 'preferences' : name;
  const label =
    fields.find((field) => field.name === key)?.title ??
    name.replaceAll('_', ' ');
  return name === 'preferred_sections' && typeof index === 'number'
    ? `${label} (choice ${index + 1})`
    : label;
}

function responseIssues(
  body: unknown,
  fields: ApplicationFormField[]
): SaveIssue[] {
  if (!isRecord(body)) return [];
  const detail = body['detail'];
  if (Array.isArray(detail)) {
    return detail.flatMap((entry: unknown) =>
      isRecord(entry) && typeof entry['msg'] === 'string'
        ? [{ field: fieldLabel(entry['loc'], fields), message: entry['msg'] }]
        : []
    );
  }
  const message = typeof detail === 'string' ? detail : body['message'];
  return typeof message === 'string' && message.trim() ? [{ message }] : [];
}

/** Describe the response without echoing submitted answers or proxy error pages. */
export function applicationSaveError(
  error: unknown,
  fields: ApplicationFormField[]
): ApplicationSaveError {
  const unconfirmed = {
    title: 'CSXL couldn’t confirm your save',
    guidance:
      'Keep this tab open. Check your saved application in another tab before trying again.'
  };
  if (!(error instanceof HttpErrorResponse)) return unconfirmed;
  const { status } = error;
  const issues = responseIssues(error.error, fields);

  switch (status) {
    case 0:
      return {
        title: 'Connection to CSXL interrupted',
        guidance:
          'Check your internet connection. Keep this tab open and check your saved application in another tab before trying again.'
      };
    case 401:
      return {
        title: 'Sign in again to save',
        guidance:
          'Keep this tab open. After signing in, return here and save your application again.',
        status
      };
    case 403:
      if (isPermissionDenied(error)) {
        return {
          title: 'Access to save this application was denied',
          guidance:
            'Check that you’re signed in with the account that owns this application.',
          issues,
          status
        };
      }
      if (
        issues.some((issue) => !/^forbidden[.!]?$/i.test(issue.message.trim()))
      ) {
        return {
          title: 'The server declined this save',
          guidance: 'Your entries are still on this page.',
          issues,
          status
        };
      }
      return {
        title: 'Your save request was blocked',
        guidance:
          'The campus network may be blocking this request. Connect to eduroam or the UNC VPN, then try saving again in this tab.',
        status
      };
    case 422:
      return {
        title: 'Check your answers to save',
        guidance:
          'Your entries are still here. Correct the affected answers and save again.',
        issues,
        status
      };
    default:
      return { ...unconfirmed, issues, status };
  }
}
