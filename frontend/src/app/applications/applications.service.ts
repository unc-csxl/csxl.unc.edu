/**
 * The Applications Service abstracts HTTP requests to the backend
 * from the components.
 *
 * @author Ajay Gandecha <agandecha@unc.edu>
 * @copyright 2024
 * @license MIT
 */

import { Injectable, signal } from '@angular/core';
import {
  FormControl,
  FormRecord,
  ValidatorFn,
  Validators
} from '@angular/forms';
import {
  ApplicationFormField,
  GTA_APPLICATION_FORM,
  UTA_APPLICATION_FORM
} from './form/application-forms';
import { HttpClient, HttpContext } from '@angular/common/http';
import { HANDLE_ERRORS_LOCALLY } from '../navigation/http-request.interceptor';
import { Application, ApplicationSectionChoice } from './applications.model';
import { Observable } from 'rxjs';

export type ApplicationAnswer =
  | string
  | number
  | ApplicationSectionChoice[]
  | null;
export type ApplicationForm = FormRecord<FormControl<ApplicationAnswer>>;

function videoLink(savedVideo: () => string | null | undefined): ValidatorFn {
  return (control) => {
    const value: unknown = control.value;
    if (value === savedVideo()) return null;
    if (!value) return { required: true };
    if (
      typeof value === 'string' &&
      /^https?:\/\/\S+$/i.test(value.trim()) &&
      URL.canParse(value.trim())
    )
      return null;
    return { videoLink: true };
  };
}

@Injectable({
  providedIn: 'root'
})
export class ApplicationsService {
  /** Signal to store the sections that a student can rank their preference for.*/
  readonly eligibleSections = signal<ApplicationSectionChoice[]>([]);
  readonly sectionLoadState = signal<'loading' | 'ready' | 'error'>('loading');

  /** Constructor */
  constructor(protected http: HttpClient) {
    this.getEligibleSections();
  }

  /**
   * Get the application for the user based on a given term.
   * @param termId: Term ID to get an application of
   * @returns the user's application
   */
  getApplication(termId: string): Observable<Application | null> {
    return this.http.get<Application | null>(
      `/api/applications/ta/user/${termId}`,
      { context: new HttpContext().set(HANDLE_ERRORS_LOCALLY, true) }
    );
  }

  /** Creates an application and returns the result. */
  createApplication(application: Application): Observable<Application> {
    return this.http.post<Application>(`/api/applications/ta`, application, {
      context: new HttpContext().set(HANDLE_ERRORS_LOCALLY, true)
    });
  }

  /** Updates an application and returns the result. */
  updateApplication(application: Application): Observable<Application> {
    return this.http.put<Application>(`/api/applications/ta`, application, {
      context: new HttpContext().set(HANDLE_ERRORS_LOCALLY, true)
    });
  }

  /**
   * Retrieves the list of eligible sections that a student can apply to for the
   * active application period.
   */
  getEligibleSections(): void {
    this.sectionLoadState.set('loading');
    this.http
      .get<
        ApplicationSectionChoice[]
      >('/api/applications/ta/eligible-sections', { context: new HttpContext().set(HANDLE_ERRORS_LOCALLY, true) })
      .subscribe({
        next: (sections) => {
          this.eligibleSections.set(sections);
          this.sectionLoadState.set('ready');
        },
        error: () => this.sectionLoadState.set('error')
      });
  }

  /**
   * Generates an application form based on the type of application.
   * Saved links entered by older clients remain valid for unrelated edits.
   */
  getForm(
    application: Application,
    savedVideo: () => string | null | undefined
  ): [ApplicationForm, ApplicationFormField[]] {
    const formGroup: ApplicationForm = new FormRecord<
      FormControl<ApplicationAnswer>
    >({});
    const fields =
      application.type === 'gta' ? GTA_APPLICATION_FORM : UTA_APPLICATION_FORM;
    for (const field of fields) {
      let value = application[field.name];
      let validators: ValidatorFn[] = field.required
        ? [Validators.required]
        : [];
      if (field.name === 'preferred_sections') {
        // null is unanswered, [] is the student's explicit choice of no courses.
        if (application.id === null) value = null;
        validators = [
          (control) => (control.value === null ? { required: true } : null)
        ];
      } else if (field.name === 'intro_video_url') {
        validators = [videoLink(savedVideo)];
      }
      formGroup.addControl(
        field.name,
        new FormControl<ApplicationAnswer>(value, validators)
      );
    }
    return [formGroup, fields];
  }
}
