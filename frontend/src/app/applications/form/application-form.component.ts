/**
 * The Application Form Component enables students to submit
 * and edit applications.
 *
 * @author Ajay Gandecha <agandecha@unc.edu>
 * @copyright 2024
 * @license MIT
 */

import {
  Component,
  DestroyRef,
  ElementRef,
  afterRenderEffect,
  inject,
  signal,
  viewChild
} from '@angular/core';
import {
  takeUntilDestroyed,
  toObservable,
  toSignal
} from '@angular/core/rxjs-interop';
import { ActivatedRoute } from '@angular/router';
import { HttpErrorResponse } from '@angular/common/http';
import {
  EMPTY,
  Subject,
  Subscription,
  combineLatest,
  concat,
  forkJoin,
  Observable,
  of,
  timer
} from 'rxjs';
import { catchError, map, startWith, switchMap } from 'rxjs/operators';
import { ApplicationFormField } from './application-forms';
import {
  ApplicationSaveError,
  SaveIssue,
  applicationSaveError,
  validationIssue
} from './application-save-error';
import { ApplicationsService, ApplicationForm } from '../applications.service';
import { Application } from '../applications.model';
import { profileResolver } from 'src/app/profile/profile.resolver';
import { Profile } from 'src/app/models.module';
import { Term } from 'src/app/academics/academics.models';
import { AcademicsService } from 'src/app/academics/academics.service';

@Component({
  selector: 'app-application-form',
  templateUrl: './application-form.component.html',
  standalone: false
})
export class ApplicationFormComponent {
  private readonly destroyRef = inject(DestroyRef);
  private readonly reload = new Subject<void>();
  private formSubscriptions = new Subscription();
  private readonly saveAlert = viewChild<ElementRef<HTMLElement>>('saveAlert');
  readonly term = signal<Term | undefined>(undefined);
  readonly showApplicationAssignmentCard = toSignal(
    toObservable(this.term).pipe(
      switchMap((term) =>
        term ? this.watchApplicationAssignmentCard(term) : of(false)
      )
    ),
    { initialValue: false }
  );
  readonly loadState = signal<'loading' | 'ready' | 'error'>('loading');
  readonly submissionState = signal<
    'idle' | 'saving' | 'submitted' | 'saved' | 'dirty'
  >('idle');
  readonly saveError = signal<ApplicationSaveError | null>(null);
  readonly copyState = signal<'idle' | 'copied' | 'manual'>('idle');
  loadNeedsSignIn = false;
  signedOut = false;
  formGroup: ApplicationForm | null = null;
  fields: ApplicationFormField[] = [];
  application: Application | null = null;
  requestedType = '';
  termId = '';

  public static Route = {
    path: ':term/:type',
    title: 'Apply',
    component: ApplicationFormComponent,
    resolve: { profile: profileResolver }
  };

  get applicationUrl(): string {
    return (
      '/apply/' +
      encodeURIComponent(this.termId) +
      '/' +
      encodeURIComponent(this.application?.type || this.requestedType)
    );
  }
  get signInUrl(): string {
    return '/auth?continue_to=' + encodeURIComponent(this.applicationUrl);
  }
  get hasSubmittedApplication(): boolean {
    return this.application?.id != null;
  }
  typeLabel(type: string): string {
    if (type === 'gta') return 'GTA';
    if (type === 'returning_uta') return 'returning UTA';
    return type === 'new_uta' ? 'UTA' : 'TA';
  }

  constructor(
    private route: ActivatedRoute,
    private applicationsService: ApplicationsService,
    academicsService: AcademicsService
  ) {
    afterRenderEffect(() => this.saveAlert()?.nativeElement.focus());
    this.destroyRef.onDestroy(() => this.formSubscriptions.unsubscribe());
    combineLatest([
      this.route.paramMap,
      this.route.data,
      this.reload.pipe(startWith(undefined))
    ])
      .pipe(
        switchMap(([params, data]) => {
          this.formSubscriptions.unsubscribe();
          this.formSubscriptions = new Subscription();
          this.termId = params.get('term') ?? '';
          this.requestedType = params.get('type') ?? '';
          const profile = data['profile'] as Profile | undefined;
          this.signedOut = !profile;
          this.formGroup = null;
          this.application = null;
          this.term.set(undefined);
          this.loadState.set('loading');
          this.loadNeedsSignIn = false;
          this.submissionState.set('idle');
          this.saveError.set(null);
          this.copyState.set('idle');
          if (!profile) return EMPTY;
          return forkJoin({
            term: academicsService.getTerm(this.termId),
            saved: this.applicationsService.getApplication(this.termId).pipe(
              catchError((error: unknown) => {
                this.loadNeedsSignIn =
                  error instanceof HttpErrorResponse && error.status === 401;
                this.loadState.set('error');
                // The independent offers panel can still use the term.
                return of(undefined);
              })
            )
          }).pipe(
            map((result) => ({ ...result, profile })),
            catchError((error: unknown) => {
              this.loadNeedsSignIn =
                error instanceof HttpErrorResponse && error.status === 401;
              this.loadState.set('error');
              return EMPTY;
            })
          );
        }),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe(({ term, saved, profile }) => {
        this.term.set(term);
        if (saved === undefined) return;
        this.application =
          saved ??
          this.buildEmptyApplication(profile, this.termId, this.requestedType);
        if (
          this.application.type === this.requestedType &&
          ['new_uta', 'gta'].includes(this.requestedType)
        ) {
          [this.formGroup, this.fields] = this.applicationsService.getForm(
            this.application,
            () =>
              this.hasSubmittedApplication
                ? this.application?.intro_video_url
                : undefined
          );
          this.formSubscriptions.add(
            this.formGroup.valueChanges.subscribe(() => this.onEdit())
          );
        }
        this.loadState.set('ready');
      });
  }
  retryLoad(): void {
    this.reload.next();
  }

  private buildEmptyApplication(
    profile: Profile,
    termId: string,
    type: string
  ): Application {
    return {
      id: null,
      user_id: profile.id!,
      term_id: termId,
      type: type,
      academic_hours: null,
      extracurriculars: null,
      expected_graduation: null,
      program_pursued: null,
      other_programs: null,
      gpa: null,
      comp_gpa: null,
      comp_227: null,
      intro_video_url: null,
      prior_experience: null,
      service_experience: null,
      additional_experience: null,
      ta_experience: null,
      best_moment: null,
      desired_improvement: null,
      advisor: null,
      preferred_sections: [],
      assignments: []
    };
  }

  private shouldShowApplicationAssignmentCard(term: Term): boolean {
    const now = Date.now();
    const termStart = new Date(term.start).getTime();

    if (Number.isNaN(termStart)) {
      return false;
    }

    const applicationsOpen = new Date(term.applications_open).getTime();
    const applicationsClose = new Date(term.applications_close).getTime();
    const applicationWindowIsOpen =
      !Number.isNaN(applicationsOpen) &&
      !Number.isNaN(applicationsClose) &&
      applicationsOpen <= now &&
      now <= applicationsClose;

    if (applicationWindowIsOpen) {
      return false;
    }

    return now >= termStart;
  }

  private watchApplicationAssignmentCard(term: Term): Observable<boolean> {
    const shouldShowAssignmentCard =
      this.shouldShowApplicationAssignmentCard(term);
    const nextTransitionDelay = this.getNextAssignmentCardTransitionDelay(term);

    if (nextTransitionDelay === null) {
      return of(shouldShowAssignmentCard);
    }

    return concat(
      of(shouldShowAssignmentCard),
      timer(nextTransitionDelay).pipe(
        switchMap(() => this.watchApplicationAssignmentCard(term))
      )
    );
  }

  private getNextAssignmentCardTransitionDelay(term: Term): number | null {
    const now = Date.now();
    const transitionTimes = [
      new Date(term.applications_open).getTime(),
      new Date(term.applications_close).getTime(),
      new Date(term.start).getTime()
    ].filter((time): time is number => !Number.isNaN(time) && time > now);

    if (transitionTimes.length === 0) {
      return null;
    }

    return Math.max(Math.min(...transitionTimes) - now, 1);
  }

  applicationWindowOpen() {
    const t = this.term();
    return (
      t &&
      Date.now() >= new Date(t.applications_open).getTime() &&
      Date.now() <= new Date(t.applications_close).getTime()
    );
  }

  private hasEdits(): boolean {
    const form = this.formGroup,
      saved = this.application;
    if (!form || !saved) return false;
    return this.fields.some((field) => {
      const value = form.controls[field.name].value;
      if (field.name === 'preferred_sections') {
        if (value === null) return saved.preferred_sections.length > 0;
        if (!Array.isArray(value)) return true;
        if (saved.id === null && !value.length) return true;
        return (
          value.length !== saved.preferred_sections.length ||
          value.some(
            (section, i) => section.id !== saved.preferred_sections[i].id
          )
        );
      }
      return (value ?? '') !== (saved[field.name] ?? '');
    });
  }

  private localIssues(): SaveIssue[] {
    const form = this.formGroup!;
    return this.fields
      .filter((field) =>
        Object.keys(form.controls[field.name].errors ?? {}).some(
          (key) => key !== 'server'
        )
      )
      .map((field) => validationIssue(field));
  }

  issuesFor(name: ApplicationFormField['name']): SaveIssue[] {
    return (
      this.saveError()?.issues.filter((issue) => issue.field === name) ?? []
    );
  }

  private onEdit(): void {
    if (this.submissionState() !== 'saving')
      this.submissionState.set(this.hasEdits() ? 'dirty' : 'idle');
    const error = this.saveError();
    if (!error?.issues.some((issue) => issue.field)) return;
    const issues = error.status
      ? error.issues.filter(
          (issue) =>
            !issue.field ||
            this.formGroup!.controls[issue.field].hasError('server')
        )
      : this.localIssues();
    this.saveError.set(issues.length ? { ...error, issues } : null);
  }

  private showError(error: ApplicationSaveError): void {
    this.copyState.set('idle');
    this.saveError.set(error);
    this.saveAlert()?.nativeElement.focus();
  }

  focusField(event: MouseEvent, field: string): void {
    event.preventDefault();
    document.getElementById('answer-' + field)?.focus();
  }

  async copyDiagnostics(): Promise<void> {
    const error = this.saveError();
    if (!error?.diagnostics) return;
    try {
      await navigator.clipboard.writeText(error.diagnostics);
      if (this.saveError() === error) this.copyState.set('copied');
    } catch {
      if (this.saveError() === error) this.copyState.set('manual');
    }
  }

  onSubmit(): void {
    const form = this.formGroup,
      original = this.application;
    if (
      !form ||
      !original ||
      this.loadState() !== 'ready' ||
      this.submissionState() === 'saving'
    )
      return;
    for (const control of Object.values(form.controls)) {
      if (control.hasError('server'))
        control.updateValueAndValidity({ emitEvent: false });
    }
    const issues = this.localIssues();
    if (issues.length) {
      form.markAllAsTouched();
      this.showError({
        title: 'Check your answers to save',
        guidance: 'Your other answers are still here.',
        issues
      });
      return;
    }
    const answers = form.getRawValue();
    const ranking = answers['preferred_sections'];
    const submission: Application = {
      ...original,
      ...answers,
      preferred_sections: Array.isArray(ranking) ? ranking : []
    };
    const first = original.id === null;
    this.submissionState.set('saving');
    this.saveError.set(null);
    const request = first
      ? this.applicationsService.createApplication(submission)
      : this.applicationsService.updateApplication(submission);
    this.formSubscriptions.add(
      request.subscribe({
        next: (saved) => {
          this.application = saved;
          this.submissionState.set(
            this.hasEdits() ? 'dirty' : first ? 'submitted' : 'saved'
          );
        },
        error: (failure: unknown) => {
          const error = applicationSaveError(failure, this.fields);
          this.submissionState.set(this.hasEdits() ? 'dirty' : 'idle');
          if (error.status === 422) {
            error.issues = error.issues.filter((issue) => {
              if (!issue.field) return true;
              const control = form.controls[issue.field];
              // A student can correct the answer while the request is in flight.
              if (control.value !== answers[issue.field]) return false;
              control.setErrors(
                { ...control.errors, server: issue.message },
                { emitEvent: false }
              );
              control.markAsTouched();
              return true;
            });
            if (error.issues.length === 0 && this.hasEdits()) {
              error.guidance =
                'Your entries are still here. Review your current answers and save again.';
            }
          }
          this.showError(error);
        }
      })
    );
  }
}
