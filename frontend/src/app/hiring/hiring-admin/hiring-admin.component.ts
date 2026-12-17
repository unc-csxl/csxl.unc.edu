/**
 * Enables the root user to make hiring decisions.
 *
 * @author Ajay Gandecha <agandecha@unc.edu>
 * @copyright 2024
 * @license MIT
 */

import {
  animate,
  state,
  style,
  transition,
  trigger
} from '@angular/animations';
import {
  Component,
  computed,
  effect,
  inject,
  signal,
  viewChild,
  WritableSignal
} from '@angular/core';
import {
  HiringAdminOverview,
  HiringCourseOption,
  HiringCourseSiteOverview
} from '../hiring.models';
import { HiringService } from '../hiring.service';
import { AcademicsService } from 'src/app/academics/academics.service';
import {
  currentTermResolver,
  termsResolver
} from 'src/app/academics/academics.resolver';
import { ActivatedRoute, Router } from '@angular/router';
import { Term } from 'src/app/academics/academics.models';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatSnackBar } from '@angular/material/snack-bar';
import { MatDialog } from '@angular/material/dialog';
import { ReleaseDraftsDialog } from '../dialogs/release-drafts-dialog/release-drafts.dialog';
import { AutomaticAssignmentDialog } from '../dialogs/automatic-assignment-dialog/automatic-assignment.dialog';
import { WorkspaceComponent } from '../offers/workspace.component';
import { PermissionService } from 'src/app/permission.service';

enum HiringAdminTableSortMethod {
  COURSE = 'Course',
  COVERAGE_ASCENDING = 'Coverage (Asc)',
  COVERAGE_DESCENDING = 'Coverage (Desc)'
}

@Component({
  selector: 'app-hiring-admin',
  templateUrl: './hiring-admin.component.html',
  styleUrl: './hiring-admin.component.css',
  animations: [
    trigger('detailExpand', [
      state('collapsed,void', style({ height: '0px', minHeight: '0' })),
      state('expanded', style({ height: '*' })),
      transition(
        'expanded <=> collapsed',
        animate('225ms cubic-bezier(0.4, 0.0, 0.2, 1)')
      )
    ])
  ],
  standalone: false
})
export class HiringAdminComponent {
  /** Route for the routing module */
  public static Route = {
    path: 'admin',
    title: 'Hiring Administration',
    component: HiringAdminComponent,
    resolve: {
      terms: termsResolver,
      currentTerm: currentTermResolver
    }
  };

  private permissions = inject(PermissionService);
  private dialog = inject(MatDialog);
  private courseWorkspace = viewChild(WorkspaceComponent);
  protected canManageHiring = computed(() =>
    this.permissions.checkSignal('hiring.admin', '*')
  );
  protected canOpenOnboarding = computed(
    () =>
      this.permissions.checkSignal('hiring.onboarding', '*') ||
      this.permissions.checkSignal('hiring.summary', '*')
  );

  /** Store list of Terms  */
  public terms: Term[];
  public selectedTermId: WritableSignal<string | undefined> = signal(undefined);

  public selectedTerm = computed(() => {
    return this.terms.find((term) => term.id === this.selectedTermId())!;
  });

  /** Store the hiring data. */
  hiringAdminOverview: WritableSignal<HiringAdminOverview | undefined> =
    signal(undefined);
  readonly courseOptions = computed<HiringCourseOption[]>(() =>
    (this.hiringAdminOverview()?.sites ?? [])
      .filter(
        (site) =>
          site.instructors.length && site.instructors.every((i) => i.email)
      )
      .map((site) => {
        const sections = site.sections
          .map(
            (s) => `${s.subject_code} ${s.course_number}-${s.section_number}`
          )
          .sort()
          .join(', ');
        const instructors = site.instructors
          .map((i) => `${i.first_name} ${i.last_name}`.trim())
          .sort()
          .join(', ');
        return {
          id: site.course_site_id,
          label: `${sections} (${instructors})`
        };
      })
      .sort((a, b) =>
        a.label.localeCompare(b.label, undefined, { numeric: true })
      )
  );
  sortMethods = HiringAdminTableSortMethod;
  sortMethod: WritableSignal<HiringAdminTableSortMethod> = signal(
    HiringAdminTableSortMethod.COURSE
  );
  readonly sortedSites = computed(() => {
    const sites = [...(this.hiringAdminOverview()?.sites ?? [])];
    const method = this.sortMethod();
    return sites.sort((a, b) => {
      if (method === HiringAdminTableSortMethod.COVERAGE_ASCENDING)
        return a.coverage - b.coverage;
      if (method === HiringAdminTableSortMethod.COVERAGE_DESCENDING)
        return b.coverage - a.coverage;
      return (a.sections[0]?.course_number ?? '').localeCompare(
        b.sections[0]?.course_number ?? ''
      );
    });
  });
  trackCourse = (_index: number, site: HiringCourseSiteOverview): number =>
    site.course_site_id;

  /** Store the columns to display in the table */
  public displayedColumns: string[] = ['sections', 'instructor'];
  /** Store the columns to display when extended */
  public columnsToDisplayWithExpand = [...this.displayedColumns, 'expand'];
  expandedSiteId: number | null = null;
  readonly queueRefresh = signal(0);

  toggleSite(siteId: number): void {
    this.expandedSiteId = this.expandedSiteId === siteId ? null : siteId;
  }

  private readonly loadOverview = effect((onCleanup) => {
    const termId = this.selectedTermId();
    this.queueRefresh();
    if (termId && this.canManageHiring()) {
      const request = this.hiringService
        .getHiringAdminOverview(termId)
        .subscribe((overview) => {
          this.hiringAdminOverview.set(overview);
        });
      onCleanup(() => request.unsubscribe());
    }
  });

  /** Constructor */
  constructor(
    private route: ActivatedRoute,
    private router: Router,
    protected hiringService: HiringService,
    protected academicsService: AcademicsService,
    private snackBar: MatSnackBar
  ) {
    // Initialize data from resolvers
    const data = this.route.snapshot.data as {
      terms: Term[];
      currentTerm: Term | undefined;
    };

    this.terms = data.terms;
    this.route.queryParamMap.pipe(takeUntilDestroyed()).subscribe((params) => {
      const id =
        this.terms.find((t) => t.id === params.get('term'))?.id ??
        data.currentTerm?.id ??
        this.terms.at(-1)?.id;
      if (id !== this.selectedTermId()) {
        this.expandedSiteId = null;
        this.hiringAdminOverview.set(undefined);
        this.selectedTermId.set(id);
      }
    });
  }

  selectTerm(id: string): void {
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { term: id },
      queryParamsHandling: 'merge'
    });
  }

  reloadData(): void {
    this.queueRefresh.update((value) => value + 1);
  }

  automaticAssignment(): void {
    const term = this.selectedTerm();
    const dialog = this.dialog.open(AutomaticAssignmentDialog, {
      data: term,
      width: '640px',
      autoFocus: 'first-heading'
    });
    const saved = dialog.componentInstance.saved;
    dialog.afterClosed().subscribe(() => {
      if (saved() && this.selectedTermId() === term.id) {
        this.reloadData();
        void this.courseWorkspace()?.load();
      }
    });
  }

  releaseDrafts(): void {
    const term = this.selectedTerm();
    this.dialog
      .open<ReleaseDraftsDialog, Term, number>(ReleaseDraftsDialog, {
        data: term,
        width: '480px',
        autoFocus: 'first-heading'
      })
      .afterClosed()
      .subscribe((count) => {
        if (count === undefined) return;
        if (this.selectedTermId() === term.id) {
          this.reloadData();
          void this.courseWorkspace()?.load();
        }
        this.snackBar.open(
          `Released ${count} ${count === 1 ? 'offer' : 'offers'} for ${term.name}.`,
          '',
          { duration: 5000 }
        );
      });
  }

  /** Upload enrollment totals and refresh data */
  updateEnrollmentTotals() {
    this.hiringService.updateEnrollmentTotals().subscribe((_) => {
      this.reloadData();
    });
  }

  /** Move all committed assignments in the selected term to final. */
  moveAllCommitsToFinal(): void {
    const term = this.selectedTerm();
    const confirmed = window.confirm(
      `Are you sure you want to move all Commit assignments for ${term.name} to Final?`
    );

    if (!confirmed) {
      return;
    }

    this.hiringService.moveAllCommitsToFinal(term.id).subscribe({
      next: (result) => {
        if (this.selectedTermId() === term.id) {
          this.reloadData();
        }

        const assignmentLabel =
          result.updated_count === 1 ? 'assignment' : 'assignments';
        this.snackBar.open(
          `Moved ${result.updated_count} ${assignmentLabel} from Commit to Final.`,
          '',
          { duration: 4000 }
        );
      },
      error: () => {
        this.snackBar.open(
          `Unable to move Commit assignments to Final for ${term.name}.`,
          'Close',
          { duration: 5000 }
        );
      }
    });
  }

  /** Download applicants CSV for selected term */
  downloadApplicantsCsv() {
    if (this.selectedTermId()) {
      this.hiringService.downloadApplicantsCsv(this.selectedTermId()!);
    }
  }

  /** Download COMP 227 matches CSV for selected term */
  downloadComp227MatchesCsv() {
    if (this.selectedTermId()) {
      this.hiringService.downloadComp227MatchesCsv(this.selectedTermId()!);
    }
  }
}
