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
  WritableSignal
} from '@angular/core';
import { PublicProfile } from 'src/app/profile/profile.service';
import {
  HiringAdminOverview,
  HiringAssignmentOverview,
  HiringCourseSiteOverview
} from '../hiring.models';
import { HiringService } from '../hiring.service';
import { AcademicsService } from 'src/app/academics/academics.service';
import {
  currentTermResolver,
  termsResolver
} from 'src/app/academics/academics.resolver';
import { ActivatedRoute } from '@angular/router';
import { Term } from 'src/app/academics/academics.models';
import { FormControl } from '@angular/forms';
import { toObservable } from '@angular/core/rxjs-interop';
import {
  OfferWorkflowService,
  localMinute,
  toInstant,
  message
} from '../offers/offer-workflow.service';
import { MatSnackBar } from '@angular/material/snack-bar';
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
  sortMethods = HiringAdminTableSortMethod;
  sortMethod: WritableSignal<HiringAdminTableSortMethod> = signal(
    HiringAdminTableSortMethod.COURSE
  );
  /** Calculate a list of sites based on the sorting method. */
  sortedSites: WritableSignal<HiringCourseSiteOverview[]> = signal([]);

  /** Effect that updates the sorting of course sites.
   *
   * NOTE: This seems like a more convoluted approach, but this is the only version that
   * Angular Material Tables support - computed signals are not supported, so we need an
   * effect, triggered by the sort method signal changing, that updates a signal storing
   * a list of sorted sites.
   */
  sortedSitesEffect = effect(
    () => {
      const courseSortingMethod = (
        a: HiringCourseSiteOverview,
        b: HiringCourseSiteOverview
      ) => {
        return (a.sections[0].course_number ?? '').localeCompare(
          b.sections[0].course_number ?? ''
        );
      };
      const coverageAscendingSortingMethod = (
        a: HiringCourseSiteOverview,
        b: HiringCourseSiteOverview
      ) => {
        return a.coverage - b.coverage;
      };
      const coverageDescendingSortingMethod = (
        a: HiringCourseSiteOverview,
        b: HiringCourseSiteOverview
      ) => {
        return b.coverage - a.coverage;
      };

      if (this.sortMethod() === HiringAdminTableSortMethod.COURSE) {
        this.sortedSites.set([
          ...(this.hiringAdminOverview()?.sites.sort(courseSortingMethod) ?? [])
        ]);
      }
      if (this.sortMethod() === HiringAdminTableSortMethod.COVERAGE_ASCENDING) {
        this.sortedSites.set([
          ...(this.hiringAdminOverview()?.sites.sort(
            coverageAscendingSortingMethod
          ) ?? [])
        ]);
      }
      if (
        this.sortMethod() === HiringAdminTableSortMethod.COVERAGE_DESCENDING
      ) {
        this.sortedSites.set([
          ...(this.hiringAdminOverview()?.sites.sort(
            coverageDescendingSortingMethod
          ) ?? [])
        ]);
      }
    },
    { allowSignalWrites: true } // Needed to update the signal.
  );

  // NOTE: This is required for mat tables.
  sortedSites$ = toObservable(this.sortedSites);

  /** Store the columns to display in the table */
  public displayedColumns: string[] = ['sections', 'instructor'];
  /** Store the columns to display when extended */
  public columnsToDisplayWithExpand = [...this.displayedColumns, 'expand'];
  /** Store the element where the dropdown is currently active */
  public expandedElement: HiringCourseSiteOverview | undefined = undefined;

  /** Effect that updates the hiring data when the selected term changes. */
  selectedTermEffect = effect(() => {
    if (this.selectedTermId() && this.canManageHiring()) {
      const term = this.terms.find(
        (term) => term.id === this.selectedTermId()
      )!;
      this.hiringService
        .getHiringAdminOverview(term.id)
        .subscribe((overview) => {
          this.hiringAdminOverview.set(overview);
        });
    }
  });

  /** Constructor */
  constructor(
    private route: ActivatedRoute,
    protected hiringService: HiringService,
    protected academicsService: AcademicsService,
    private workflow: OfferWorkflowService,
    private snackBar: MatSnackBar
  ) {
    // Initialize data from resolvers
    const data = this.route.snapshot.data as {
      terms: Term[];
      currentTerm: Term | undefined;
    };

    this.terms = data.terms;
    this.selectedTermId.set(
      this.terms.find(
        (t) => t.id === this.route.snapshot.queryParamMap.get('term')
      )?.id ??
        data.currentTerm?.id ??
        this.terms.at(-1)?.id
    );
  }

  /**
   * Reload the data on the creation and deletion of assignments so that
   * the coverage calculations can be re-performed.
   */
  queueRefresh = 0;
  editingCycle = false;
  cycleDeadline = '';
  editCycle() {
    this.cycleDeadline = localMinute(
      this.selectedTerm().hiring_deadline!,
      true
    );
    this.editingCycle = true;
  }
  async saveCycle() {
    try {
      const deadline = toInstant(this.cycleDeadline, true);
      const term = this.selectedTerm();
      await this.workflow.write('PUT', 'admin/' + term.id + '/settings', {
        default_deadline: deadline
      });
      term.hiring_deadline = deadline;
      this.editingCycle = false;
    } catch (e) {
      this.snackBar.open(message(e), 'Close');
    }
  }
  reloadData() {
    this.queueRefresh++;
    let expanded = this.expandedElement;
    if (this.selectedTermId()) {
      const term = this.terms.find(
        (term) => term.id === this.selectedTermId()
      )!;
      this.hiringService
        .getHiringAdminOverview(term.id)
        .subscribe((overview) => {
          this.hiringAdminOverview.set(overview);
          this.expandedElement = overview.sites.find(
            (s) => s.course_site_id === expanded?.course_site_id
          );
        });
    }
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
