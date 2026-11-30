/**
 * The Term editor page enables the administrator to add and edit
 * terms.
 *
 * @author Ajay Gandecha <agandecha@unc.edu>
 * @copyright 2023
 * @license MIT
 */

import { DatePipe } from '@angular/common';
import { Component, inject } from '@angular/core';
import { FormBuilder, Validators } from '@angular/forms';
import { MatSnackBar } from '@angular/material/snack-bar';
import { ActivatedRoute, CanActivateFn, Route, Router } from '@angular/router';
import { combineLatest, firstValueFrom, map } from 'rxjs';
import { Term, TermInput } from 'src/app/academics/academics.models';
import { termResolver } from 'src/app/academics/academics.resolver';
import { AcademicsService } from 'src/app/academics/academics.service';
import {
  localMinute,
  message,
  OfferWorkflowService,
  toInstant
} from 'src/app/hiring/offers/offer-workflow.service';
import { PermissionService } from 'src/app/permission.service';

const canActivateEditor: CanActivateFn = (route) => {
  const id = route.params['id'];
  const permissions = inject(PermissionService);
  return id === 'new'
    ? permissions.check('academics.term.create', 'term/')
    : combineLatest([
        permissions.check('academics.term.update', `term/${id}`),
        permissions.check('hiring.admin', '*')
      ]).pipe(map(([termEditor, hiringLead]) => termEditor || hiringLead));
};

@Component({
  selector: 'app-term-editor',
  templateUrl: './term-editor.component.html',
  standalone: false
})
export class TermEditorComponent {
  static Route: Route = {
    path: 'term/edit/:id',
    component: TermEditorComponent,
    title: 'Term Editor',
    canActivate: [canActivateEditor],
    resolve: { term: termResolver }
  };
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  private academics = inject(AcademicsService);
  private offers = inject(OfferWorkflowService);
  private snackBar = inject(MatSnackBar);
  private dates = inject(DatePipe);
  private builder = inject(FormBuilder).nonNullable;
  readonly term = this.route.snapshot.data['term'] as Term;
  readonly termId = this.route.snapshot.params['id'] as string;
  readonly hiringOnly =
    this.termId !== 'new' &&
    !inject(PermissionService).checkSignal(
      'academics.term.update',
      `term/${this.termId}`
    );
  private readonly fromHiring =
    this.hiringOnly ||
    this.route.snapshot.queryParamMap.get('from') === 'hiring';
  readonly returnLink = this.fromHiring
    ? '/hiring/admin'
    : '/academics/admin/term';
  readonly returnParams = this.fromHiring ? { term: this.termId } : {};
  saving = false;

  readonly termForm = this.builder.group({
    id: [this.term.id, Validators.required],
    name: [this.term.name, Validators.required],
    start: [this.localTime(this.term.start), Validators.required],
    end: [this.localTime(this.term.end), Validators.required],
    applications_open: this.localTime(this.term.applications_open),
    applications_close: this.localTime(this.term.applications_close),
    hiring_offers_enabled: this.term.hiring_offers_enabled,
    hiring_deadline: this.term.hiring_deadline
      ? localMinute(this.term.hiring_deadline, true)
      : ''
  });

  private localTime(value: Date): string {
    return this.dates.transform(value, 'yyyy-MM-ddTHH:mm') ?? '';
  }

  async onSubmit(): Promise<void> {
    if (this.saving || (!this.hiringOnly && this.termForm.invalid)) return;
    const fields = this.termForm.getRawValue();
    this.saving = true;
    try {
      const deadline =
        fields.hiring_offers_enabled && fields.hiring_deadline
          ? toInstant(fields.hiring_deadline, true)
          : null;
      if (this.hiringOnly) {
        await this.offers.write('PUT', `admin/${this.term.id}/settings`, {
          default_deadline: deadline
        });
      } else {
        const { hiring_offers_enabled, hiring_deadline, ...academicFields } =
          fields;
        const creating = this.termId === 'new';
        const input: TermInput = {
          ...academicFields,
          applications_open: fields.applications_open || null,
          applications_close: fields.applications_close || null
        };
        if (creating || this.termForm.controls.hiring_offers_enabled.dirty)
          input.hiring_offers_enabled = hiring_offers_enabled;
        if (creating || this.termForm.controls.hiring_deadline.dirty)
          input.hiring_deadline = deadline;
        await firstValueFrom(
          creating
            ? this.academics.createTerm(input)
            : this.academics.updateTerm(input)
        );
      }
      await this.router.navigate([this.returnLink], {
        queryParams: this.returnParams
      });
      this.snackBar.open(
        this.hiringOnly ? 'Offer deadline saved' : 'Term saved',
        '',
        { duration: 2000 }
      );
    } catch (error: unknown) {
      this.snackBar.open(message(error), 'Close');
    } finally {
      this.saving = false;
    }
  }
}
