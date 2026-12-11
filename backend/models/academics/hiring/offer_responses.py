"""Wire types for individual TA offers, course rosters and HR appointments."""

from datetime import date, datetime
from typing import Literal, NotRequired, TypedDict

from pydantic import ConfigDict, JsonValue, with_config

from backend.models.pagination import PaginationParams

type StaffAudience = Literal["admin", "hr", "summary"]
type Audience = Literal["student", "instructor"] | StaffAudience


class OfferContact(TypedDict):
    name: str
    email: str


class LevelTerms(TypedDict):
    level: str
    level_id: int
    compensation: str
    credit: bool
    classification: str
    load: float


class CourseTerms(TypedDict):
    course: str
    instructors: list[OfferContact]


@with_config(ConfigDict(extra="allow"))
class OfferTerms(LevelTerms, CourseTerms):
    """Issued and signed snapshots retain any additional terms from earlier versions."""

    student: str
    hours: NotRequired[JsonValue]  # Retained on historical signed terms.


class OfferReceipt(TypedDict):
    offer_id: int
    version: int
    decision: str
    at: datetime | None
    terms: OfferTerms


class AssignmentStatusFields(TypedDict):
    id: int
    user_id: int
    course_site_id: int
    revision: int
    status: str
    offer_id: int | None
    version: int
    deadline: datetime | None
    ends_on: date | None


class CoordinatorStatus(AssignmentStatusFields):
    actions: list[str]


class RosterAssignment(AssignmentStatusFields):
    student: str
    onyen: str
    email: str
    level: str
    cleared_to_start: bool
    i9_stage: NotRequired[str | None]
    assignment_group: NotRequired[str]
    history_available: NotRequired[bool]


class OfferPlacement(CoordinatorStatus):
    cleared_to_start: bool
    terms: OfferTerms
    receipts: list[OfferReceipt]


class StudentOffer(OfferPlacement):
    i9_stage: str | None
    offer_updated: bool
    term_name: str
    server_time: datetime
    term_i9_verified: bool
    section2_due_on: NotRequired[date | None]
    first_work_on: NotRequired[date | None]


class StaffPlacement(OfferPlacement):
    position_number: str
    epar: str
    i9: str
    hr_started_at: datetime | None
    history_available: bool
    assignment_group: NotRequired[str]
    i9_stage: NotRequired[str | None]
    notes: NotRequired[str]
    pid: NotRequired[int]
    email: NotRequired[str]
    overdue: NotRequired[bool]
    first_work_on: NotRequired[date | None]
    section2_due_on: NotRequired[date | None]
    covered_count: NotRequired[int]


class CourseStaffingTarget(TypedDict):
    enrollment: int
    undergraduate: int
    graduate: float


class RosterCourse(TypedDict):
    title: str
    term_name: str
    uses_offers: bool
    staffing: CourseStaffingTarget | None


class HiringNavigation(TypedDict):
    can_view_preferences: bool
    has_assignments: bool
    has_active: bool
    roster: RosterCourse | None


class OfferCounts(TypedDict):
    pending: int
    historical: int


class HRWorkCounts(TypedDict):
    appointments: int
    payroll_changes: int


class StudentIdentity(OfferContact):
    id: int


class AutomaticDraft(TypedDict):
    course_site_id: int
    course: str
    user_id: int
    student: str
    application_review_id: int
    level_id: int
    level: str


class AutomaticAssignmentResult(TypedDict):
    drafts: list[AutomaticDraft]


class CommandDetails(TypedDict, total=False):
    offer_id: int
    decision: str
    at: datetime | str | None
    terms: OfferTerms
    completion_id: int
    affected_ids: list[int]
    automatic_drafts: list[AutomaticDraft]
    case_id: int
    case_revision: int


class CommandResult(CommandDetails):
    id: int
    revision: NotRequired[int]
    status: NotRequired[str]


class DecisionResult(TypedDict):
    id: int
    offer_id: int
    decision: str
    at: datetime | str | None
    terms: OfferTerms
    revision: NotRequired[int]
    status: NotRequired[str]


class AppointmentError(TypedDict):
    id: int
    error: str
    code: int


class Page[T](TypedDict):
    items: list[T]
    length: int
    params: PaginationParams


class InstructorRoster(Page[RosterAssignment]):
    workflow: Literal[True]
    has_open_deadline: bool
    has_end_date: bool
    term_id: str
    title: str
    term_name: str


class AppointmentQuery(TypedDict, total=False):
    scope: str | None
    status: str
    filter: str
    course: str
    instructor: str
    stage: str
    missing: bool


class AppointmentPageParams(TypedDict):
    page: int | None
    page_size: int | None


class AppointmentPage(TypedDict):
    items: list[StaffPlacement]
    length: int
    total: NotRequired[int]
    params: AppointmentPageParams | PaginationParams
    can_manage_hr: bool


class FilterOption(TypedDict):
    value: str
    name: str


class AppointmentFilterOptions(TypedDict):
    courses: list[str]
    instructors: list[FilterOption]


class HistoryEvent(TypedDict):
    id: int
    action: str
    actor: str
    at: datetime
    previous: str
    status: str
    offer_id: int | None
    details: dict[str, JsonValue]


class InstructorHistoryTerms(TypedDict):
    course: str
    level: str
    credit: bool
    compensation: str
    load: float


class OfferVersion(TypedDict):
    id: int
    version: int
    issued_at: datetime
    issued_by: NotRequired[int]
    initial_deadline: datetime
    deadline: datetime
    terms: OfferTerms | InstructorHistoryTerms
    decision_terms: OfferTerms | InstructorHistoryTerms | None
    decision: str | None
    decided_at: datetime | None


class AssignmentHistory(TypedDict):
    events: list[HistoryEvent]
    versions: list[OfferVersion]
    student: str
    course: str
    i9_stage: str | None
    level: str
    status: str
    cleared_to_start: bool
    ends_on: date | None


class ChangeSnapshot(TypedDict):
    case_id: int
    case_revision: int
    instruction: str
    case_status: str
    owner_id: int | None
    outcome: str | None
    evidence: str
    effective_on: str | None
    last_working_on: str | None
    proposed_terms: dict[str, JsonValue]
    follow_up_on: str | None


class PayrollChange(ChangeSnapshot):
    id: int
    assignment_id: int
    assignment_revision: int
    user_id: int
    offer_id: int
    kind: str
    reported_on: date
    owner: str | None
    claim_due_on: date
    overdue: bool
    opened_at: datetime
    changed_by: str | None
    acknowledged_at: NotRequired[datetime]
    resolved_at: NotRequired[datetime]
    before_terms: dict[str, JsonValue]
    terms: OfferTerms
    assignment_status: str
    position_number: str
    epar: str
    hr_started_at: datetime | None
    replacement_id: int | None
    replacement_status: str | None
    replacement_decided_at: datetime | None


class PayrollQueue(TypedDict):
    hr: bool
    lead: bool
    actor_id: int
    items: list[PayrollChange]
