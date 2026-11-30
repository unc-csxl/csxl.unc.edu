/**
 * The Hiring Service abstracts HTTP requests to the backend
 * from the components.
 *
 * @author Ajay Gandecha <agandecha@unc.edu>
 * @copyright 2024
 * @license MIT
 */

import { HttpClient, HttpParams } from '@angular/common/http';
import { computed, Injectable, signal, WritableSignal } from '@angular/core';
import { Observable, tap } from 'rxjs';
import {
  ConflictCheck,
  HiringAdminCourseOverview,
  HiringAdminOverview,
  HiringAssignmentBulkUpdateResult,
  HiringAssignmentDraft,
  HiringAssignmentOverview,
  HiringLevel,
  HiringStatus,
  HigherRankedSelection
} from './hiring.models';
import saveAs from 'file-saver';
import { PermissionService } from '../permission.service';

@Injectable({
  providedIn: 'root'
})
export class HiringService {
  /** Constructor */
  constructor(
    protected http: HttpClient,
    permission: PermissionService
  ) {
    permission.check('hiring.admin', '*').subscribe((canManage) => {
      if (canManage) this.getHiringLevels();
    });
  }

  /**
   * Retrieves the hiring status for a course site.
   * @param courseSiteId: ID of the course site to get the hiring status for.
   * @returns the hiring status.
   */
  getStatus(courseSiteId: number): Observable<HiringStatus> {
    return this.http.get<HiringStatus>(`/api/hiring/${courseSiteId}`);
  }

  /**
   * Updates the hiring status for a course site.
   * @param courseSiteId: ID of the course site to update the hiring status for.
   * @param status: New status.
   * @returns the new hiring status.
   */
  updateStatus(
    courseSiteId: number,
    status: HiringStatus
  ): Observable<HiringStatus> {
    return this.http.put<HiringStatus>(`/api/hiring/${courseSiteId}`, status);
  }

  getHigherRankedSelections(
    siteId: number,
    reviewId: number
  ): Observable<HigherRankedSelection[]> {
    return this.http.get<HigherRankedSelection[]>(
      `/api/hiring/${siteId}/reviews/${reviewId}/higher-ranked-selections`
    );
  }

  setDesiredLevel(
    siteId: number,
    reviewId: number,
    levelId: number | null
  ): Observable<{ desired_level_id: number | null }> {
    return this.http.patch<{ desired_level_id: number | null }>(
      `/api/hiring/${siteId}/reviews/${reviewId}/level`,
      { desired_level_id: levelId }
    );
  }

  /**
   * Returns the state of hiring to the admin.
   * @param termId: ID for the term to get the hiring data for.
   * @returns { Observable<HiringAdminOverview> }
   */
  getHiringAdminOverview(termId: string): Observable<HiringAdminOverview> {
    return this.http.get<HiringAdminOverview>(`/api/hiring/admin/${termId}`);
  }

  /** Moves every committed assignment in a term to the final stage. */
  moveAllCommitsToFinal(
    termId: string
  ): Observable<HiringAssignmentBulkUpdateResult> {
    return this.http.put<HiringAssignmentBulkUpdateResult>(
      `/api/hiring/admin/${termId}/finalize_commits`,
      null
    );
  }

  /**
   * Returns the state of hiring for a course.
   */
  getHiringAdminCourseOverview(
    courseId: number
  ): Observable<HiringAdminCourseOverview> {
    return this.http.get<HiringAdminCourseOverview>(
      `/api/hiring/admin/course/${courseId}`
    );
  }

  private hiringLevelsSignal: WritableSignal<HiringLevel[]> = signal([]);
  hiringLevels = this.hiringLevelsSignal.asReadonly();
  activeHiringlevels = computed(() => {
    return this.hiringLevels().filter(
      (h) => h.is_active && h.catalog !== 'offers'
    );
  });
  getHiringLevels() {
    this.http.get<HiringLevel[]>(`/api/hiring/level`).subscribe((levels) => {
      this.hiringLevelsSignal.set(levels);
    });
  }

  getHiringLevel(id: number): HiringLevel | undefined {
    return this.hiringLevels().find((level) => level.id === id);
  }

  createHiringLevel(level: HiringLevel): Observable<HiringLevel> {
    return this.http.post<HiringLevel>(`/api/hiring/level`, level).pipe(
      tap((level) =>
        this.hiringLevelsSignal.update((old) => {
          return [...old, level];
        })
      )
    );
  }

  updateHiringLevel(level: HiringLevel): Observable<HiringLevel> {
    return this.http
      .put<HiringLevel>(`/api/hiring/level`, level)
      .pipe(
        tap((saved) =>
          this.hiringLevelsSignal.update((levels) =>
            levels.map((item) => (item.id === saved.id ? saved : item))
          )
        )
      );
  }

  createHiringAssignment(
    assignment: HiringAssignmentDraft
  ): Observable<HiringAssignmentOverview> {
    return this.http.post<HiringAssignmentOverview>(
      `/api/hiring/assignment`,
      assignment
    );
  }

  updateHiringAssignment(
    assignment: HiringAssignmentDraft
  ): Observable<HiringAssignmentOverview> {
    return this.http.put<HiringAssignmentOverview>(
      `/api/hiring/assignment`,
      assignment
    );
  }

  deleteHiringAssignment(assignmentId: number) {
    return this.http.delete(`/api/hiring/assignment/${assignmentId}`);
  }

  updateEnrollmentTotals() {
    return this.http.get(`/api/academics/section/update-enrollments`);
  }

  downloadHiringSummaryCsv(termId: string) {
    const params = new HttpParams();
    return this.http
      .get(`/api/hiring/summary/${termId}/csv`, {
        responseType: 'blob'
      })
      .subscribe((response) => {
        saveAs(response, `hiring-export-${termId}.csv`);
      });
  }

  downloadCourseHiringCsv(courseSiteId: number) {
    const params = new HttpParams();
    return this.http
      .get(`/api/hiring/${courseSiteId}/csv`, {
        responseType: 'blob'
      })
      .subscribe((response) => {
        saveAs(response, `applications-export.csv`);
      });
  }

  downloadHiringAssignmentsCsv(courseSiteId: number) {
    const params = new HttpParams();
    return this.http
      .get(`/api/hiring/assignments/${courseSiteId}/csv`, {
        responseType: 'blob'
      })
      .subscribe((response) => {
        saveAs(response, `hiring-assignments.csv`);
      });
  }

  downloadApplicantsCsv(termId: string) {
    const params = new HttpParams();
    return this.http
      .get(`/api/hiring/admin/${termId}/csv`, {
        responseType: 'blob'
      })
      .subscribe((response) => {
        saveAs(response, `applicants-${termId}.csv`);
      });
  }

  downloadComp227MatchesCsv(termId: string) {
    return this.http
      .get(`/api/hiring/admin/${termId}/comp-227-matches/csv`, {
        responseType: 'blob'
      })
      .subscribe((response) => {
        saveAs(response, `comp-227-matches-${termId}.csv`);
      });
  }

  conflictCheck(applicationId: number) {
    const params = new HttpParams();
    return this.http.get<ConflictCheck>(
      `/api/hiring/conflict_check/${applicationId}`
    );
  }
}
