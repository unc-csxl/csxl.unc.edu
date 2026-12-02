/**
 * Enables instructors to view more information about an applicant.
 *
 * @author Ajay Gandecha <agandecha@unc.edu>
 * @copyright 2024
 * @license MIT
 */

import { Component, Inject, OnDestroy, OnInit } from '@angular/core';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import {
  ApplicationReviewOverview,
  HigherRankedSelection,
  HiringStatus
} from '../../hiring.models';
import { FormControl } from '@angular/forms';
import { HiringService } from '../../hiring.service';
import { Observable, Subscription, catchError, debounceTime, of } from 'rxjs';

const applicationTime = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York',
  weekday: 'short',
  month: 'short',
  day: 'numeric',
  year: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
  timeZoneName: 'short'
});

export interface ApplicationDialogData {
  courseSiteId: number;
  review: ApplicationReviewOverview;
  viewOnly?: boolean;
  status?: HiringStatus;
}

@Component({
  selector: 'app-application-dialog',
  templateUrl: './application-dialog.dialog.html',
  styleUrl: './application-dialog.dialog.css',
  standalone: false
})
export class ApplicationDialog implements OnInit, OnDestroy {
  protected formatTime(instant: string): string {
    return applicationTime.format(new Date(instant));
  }

  notes = new FormControl('');
  private notesSubscription?: Subscription;
  savingLevel = false;
  levelError = '';
  higherSelections$?: Observable<HigherRankedSelection[] | 'unavailable'>;
  selectedLevel: number | null;

  constructor(
    protected hiringService: HiringService,
    protected dialogRef: MatDialogRef<ApplicationDialog>,
    @Inject(MAT_DIALOG_DATA) public data: ApplicationDialogData
  ) {
    this.notes.setValue(data.review.notes);
    this.selectedLevel =
      data.review.desired_level_id ?? data.review.default_level_id;
  }

  /** Save the notes data as the user types, with a debounce of 200ms. */
  ngOnInit(): void {
    const review = this.data.review;
    if (review.id !== null && (review.applicant_course_ranking ?? 0) > 1) {
      this.higherSelections$ = this.hiringService
        .getHigherRankedSelections(this.data.courseSiteId, review.id)
        .pipe(catchError(() => of('unavailable' as const)));
    }
    if (!this.data.viewOnly) {
      this.notesSubscription = this.notes.valueChanges
        .pipe(debounceTime(200))
        .subscribe((_) => {
          this.saveData();
        });
    }
  }

  /** Unsubsribe from the notes subscription when the page is closed. */
  ngOnDestroy(): void {
    this.notesSubscription?.unsubscribe();
  }

  setLevel(levelId: number | null) {
    const review = this.data.review;
    if (this.data.viewOnly || review.id === null || this.savingLevel) return;
    this.savingLevel = true;
    this.dialogRef.disableClose = true;
    this.levelError = '';
    this.selectedLevel = levelId;
    this.hiringService
      .setDesiredLevel(this.data.courseSiteId, review.id, levelId)
      .subscribe({
        next: ({ desired_level_id }) => {
          review.desired_level_id = desired_level_id;
          this.selectedLevel = desired_level_id ?? review.default_level_id;
          this.savingLevel = this.dialogRef.disableClose = false;
        },
        error: (err) => {
          this.selectedLevel =
            review.desired_level_id ?? review.default_level_id;
          this.levelError =
            err.error?.detail || 'Could not save the desired hiring level.';
          this.savingLevel = this.dialogRef.disableClose = false;
        }
      });
  }

  youtubeVideoId(): string | undefined {
    let splitUrl = this.data.review.application.intro_video_url?.split('?v=');
    return (splitUrl?.length ?? 0 > 0) ? splitUrl![1] : undefined;
  }

  saveData() {
    const status = this.data.status!;
    const entry = [
      ...status.not_preferred,
      ...status.not_processed,
      ...status.preferred
    ].find((review) => review.id === this.data.review.id);
    if (!entry) return;
    entry.notes = this.notes.value ?? '';

    // Persist the data
    this.hiringService
      .updateStatus(this.data.courseSiteId, this.data.status!)
      .subscribe((hiringStatus) => {
        this.data.status = hiringStatus;
      });
  }
}
