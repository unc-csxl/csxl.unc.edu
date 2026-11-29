import { Component, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { toSignal } from '@angular/core/rxjs-interop';
import { PageEvent } from '@angular/material/paginator';
import { ActivatedRoute } from '@angular/router';
import { map, of, startWith, Subject, switchMap } from 'rxjs';
import {
  DEFAULT_PAGINATION_PARAMS,
  Paginated,
  PaginationParams
} from 'src/app/pagination';
import type { HiringNavigation } from '../hiring-page/hiring-page.component';
import { InstructorAssignmentOverview } from '../hiring.models';
import { HiringService } from '../hiring.service';

@Component({
  selector: 'app-hiring-assignments',
  templateUrl: './hiring-assignments.component.html',
  styleUrl: './hiring-assignments.component.css',
  standalone: false
})
export class HiringAssignmentsComponent {
  public static Route = {
    path: 'assignments',
    title: 'Hiring Assignments',
    component: HiringAssignmentsComponent
  };

  private readonly route = inject(ActivatedRoute).parent!;
  private readonly http = inject(HttpClient);
  protected readonly hiringService = inject(HiringService);
  protected readonly displayedColumns = [
    'name',
    'onyen',
    'email',
    'level',
    'i9'
  ];
  protected readonly pageChanges = new Subject<PageEvent>();

  private readonly course$ = this.route.data.pipe(
    map((data) => {
      const { roster } = data['hiringNavigation'] as HiringNavigation;
      return {
        siteId: Number(this.route.snapshot.paramMap.get('courseSiteId')),
        roster,
        heading: roster
          ? `${roster.term_name} Hiring Assignments for ${roster.title}`
          : ''
      };
    })
  );
  protected readonly course = toSignal(this.course$, { requireSync: true });

  protected readonly legacyPage$ = this.course$.pipe(
    switchMap(({ siteId, roster }) => {
      if (!roster || roster.uses_offers) return of(undefined);
      return this.pageChanges.pipe(
        startWith({
          pageIndex: 0,
          pageSize: DEFAULT_PAGINATION_PARAMS.page_size
        }),
        switchMap(({ pageIndex, pageSize }) =>
          this.http.get<
            Paginated<InstructorAssignmentOverview, PaginationParams>
          >(`/api/hiring/assignments/${siteId}`, {
            params: { page: pageIndex, page_size: pageSize }
          })
        )
      );
    })
  );
}
