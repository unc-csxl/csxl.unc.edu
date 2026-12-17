import {
  Component,
  computed,
  effect,
  inject,
  signal,
  viewChild,
  WritableSignal
} from '@angular/core';
import { ActivatedRoute, convertToParamMap, Router } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Term } from 'src/app/academics/academics.models';
import {
  currentTermResolver,
  termsResolver
} from 'src/app/academics/academics.resolver';
import { PermissionService } from 'src/app/permission.service';
import { HiringService } from '../hiring.service';
import { AcademicsService } from 'src/app/academics/academics.service';
import { Paginated, PaginationParams, Paginator } from 'src/app/pagination';
import {
  HiringAssignmentDraft,
  HiringAssignmentSummaryOverview
} from '../hiring.models';
import { PageEvent } from '@angular/material/paginator';
import { ChangeQueueComponent } from '../offers/change-queue.component';
import {
  HRWorkCounts,
  OfferWorkflowService
} from '../offers/offer-workflow.service';
import {
  appointmentParams,
  readAppointmentQuery,
  sameAppointmentQuery
} from '../offers/appointment-query';

const DEFAULT_PAGINATION_PARAMS = {
  page: 0,
  page_size: 50,
  order_by: '',
  filter: ''
} as PaginationParams;

@Component({
  selector: 'app-hiring-summary',
  host: { '(window:focus)': 'refreshWork()' },
  templateUrl: './hiring-summary.component.html',
  styleUrl: './hiring-summary.component.scss',
  standalone: false
})
export class HiringSummaryComponent {
  /** Route for the routing module */
  public static Route = {
    path: 'summary',
    title: 'Hiring Onboarding',
    component: HiringSummaryComponent,
    resolve: {
      terms: termsResolver,
      currentTerm: currentTermResolver
    }
  };

  private permissions = inject(PermissionService);
  protected canManageHr = computed(() =>
    this.permissions.checkSignal('hiring.onboarding', '*')
  );

  protected payrollTab = signal(false);
  private readonly payrollQueue = viewChild(ChangeQueueComponent);
  protected queryParams = signal(convertToParamMap({}));
  protected appointmentQuery = computed(
    () => readAppointmentQuery(this.queryParams(), this.canManageHr()),
    { equal: sameAppointmentQuery }
  );

  /** Store list of Terms  */
  public terms: Term[];
  public selectedTermId: WritableSignal<string | undefined> = signal(undefined);

  public selectedTerm = computed(() => {
    return this.terms.find((term) => term.id === this.selectedTermId())!;
  });

  private workflow = inject(OfferWorkflowService);
  private countsRevision = signal(0);
  protected counts = signal<HRWorkCounts | null>(null);
  private readonly loadCounts = effect((onCleanup) => {
    const term = this.selectedTerm();
    this.payrollTab();
    this.countsRevision();
    this.counts.set(null);
    if (term?.hiring_offers_enabled && this.canManageHr()) {
      const request = this.workflow.workCounts(term.id).subscribe({
        next: (counts) => this.counts.set(counts),
        error: () => this.counts.set(null)
      });
      onCleanup(() => request.unsubscribe());
    }
  });

  protected refreshCounts(): void {
    this.countsRevision.update((n) => n + 1);
  }

  protected refreshWork(): void {
    const queue = this.payrollQueue();
    if (queue && !queue.busy && !queue.caseId) {
      void queue.load();
    } else {
      this.refreshCounts();
    }
  }

  /** Effect that updates the hiring data when the selected term changes. */
  selectedTermEffect = effect(() => {
    if (this.selectedTermId() && !this.selectedTerm()?.hiring_offers_enabled) {
      const term = this.terms.find(
        (term) => term.id === this.selectedTermId()
      )!;
      // Load paginated data
      this.assignmentsPaginator.changeApiRoute(
        `/api/hiring/summary/${term.id}`
      );

      this.assignmentsPaginator
        .loadPage(this.previousPaginationParams)
        .subscribe((page) => {
          this.assignmentsPage.set(page);
        });
    }
  });

  /** Encapsulated future events paginator and params */
  private assignmentsPaginator: Paginator<HiringAssignmentSummaryOverview>;
  assignmentsPage: WritableSignal<
    Paginated<HiringAssignmentSummaryOverview, PaginationParams> | undefined
  > = signal(undefined);
  private previousPaginationParams: PaginationParams =
    DEFAULT_PAGINATION_PARAMS;

  public displayedColumns: string[] = [
    'name',
    'course',
    'level',
    'i9',
    'position_number',
    'epar',
    'notes'
  ];

  /** Current search bar query */
  public searchBarQuery: WritableSignal<string> = signal('');

  // TODO: ADD DEBOUNCE
  /**
   * Effect that refreshes the  pagination when the search bar text changes.
   */
  searchBarEffect = effect(() => {
    if (this.selectedTerm()?.hiring_offers_enabled) return;
    // Update the parameters with the new date range
    let paginationParams = this.previousPaginationParams;
    paginationParams.filter = this.searchBarQuery();

    // Refresh the data
    this.assignmentsPaginator.loadPage(paginationParams).subscribe((page) => {
      this.assignmentsPage.set(page);
      this.previousPaginationParams = paginationParams;
    });
  });

  /** Constructor */
  constructor(
    private route: ActivatedRoute,
    private router: Router,
    protected hiringService: HiringService,
    protected academicsService: AcademicsService
  ) {
    // Initialize data from resolvers
    const data = this.route.snapshot.data as {
      terms: Term[];
      currentTerm: Term | undefined;
    };

    this.terms = data.terms;
    this.route.queryParamMap.pipe(takeUntilDestroyed()).subscribe((params) => {
      this.queryParams.set(params);
      this.payrollTab.set(params.get('tab') === 'payroll');
      this.selectedTermId.set(
        this.terms.find((term) => term.id === params.get('term'))?.id ??
          data.currentTerm?.id ??
          this.terms.at(-1)?.id
      );
    });

    // Load paginated data
    this.assignmentsPaginator = new Paginator<HiringAssignmentSummaryOverview>(
      `/api/hiring/summary/${this.selectedTermId()}`
    );
  }

  selectTab(index: number) {
    const payroll = index === 1;
    if (this.payrollTab() !== payroll) {
      void this.router.navigate([], {
        relativeTo: this.route,
        queryParams: { tab: payroll ? 'payroll' : null },
        queryParamsHandling: 'merge'
      });
    }
  }

  selectTerm(term: string) {
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { ...appointmentParams(), resolved: null, term },
      queryParamsHandling: 'merge'
    });
  }

  selectResolved(resolved: boolean): void {
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: {
        term: this.selectedTermId(),
        resolved: resolved ? 'true' : null
      },
      queryParamsHandling: 'merge'
    });
  }

  /** Handles a pagination event for the future office hours table */
  handlePageEvent(e: PageEvent) {
    let paginationParams = this.assignmentsPage()!.params;
    paginationParams.page = e.pageIndex;
    paginationParams.page_size = e.pageSize;
    this.assignmentsPaginator.loadPage(paginationParams).subscribe((page) => {
      this.assignmentsPage.set(page);
      this.previousPaginationParams = paginationParams;
    });
  }

  /** Save changes */
  updateAssignment(assignmentIndex: number) {
    let assignment = this.assignmentsPage()!.items[assignmentIndex]!;
    let draft: HiringAssignmentDraft = {
      id: assignment.id,
      user_id: assignment.user.id,
      term_id: this.selectedTerm()!.id,
      application_review_id: assignment.application_review_id,
      course_site_id: assignment.course_site_id!,
      level: assignment.level,
      status: assignment.status,
      position_number: assignment.position_number,
      epar: assignment.epar,
      i9: assignment.i9,
      notes: assignment.notes,
      created: new Date(), // will be overrided
      modified: new Date()
    };
    this.hiringService.updateHiringAssignment(draft).subscribe((_) => {});
  }

  /** Export CSV button pressed */
  exportCsv() {
    this.hiringService.downloadHiringSummaryCsv(this.selectedTerm()!.id);
  }
}
