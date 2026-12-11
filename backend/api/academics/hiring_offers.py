"""API for the term-scoped offer, receipt and HR workflow."""

from collections.abc import Callable, Iterable, Mapping, Sequence

import csv
import io
from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import Response
from sqlalchemy import case, func, or_, select
from sqlalchemy.orm import selectinload, joinedload

from backend.api.authentication import registered_user
from backend.entities import (
    HiringAssignmentEntity as Assignment,
    HiringEventEntity as Event,
    HRChangeEntity as Change,
    UserEntity,
    IssuedOfferEntity,
)
from backend.entities.office_hours import CourseSiteEntity
from backend.entities.academics.section_entity import SectionEntity
from backend.models.academics.hiring import offer_responses as schema
from backend.models.pagination import PaginationParams
from backend.models.user import User
from backend.models.academics.hiring.offer_workflow import (
    Action,
    CaseAction,
    Command,
    CycleSettings,
    Decision,
    DraftReleasePreview,
    EditDraft,
    ExistingI9Confirmation,
    Onboarding,
    PayrollEdit,
    ReleaseDrafts,
    ReleasedDrafts,
    Invitation,
    I9DateDefaults,
)
from backend.services.academics.hiring import HiringService, course_staffing_target
from backend.services.academics.offer_workflow import OfferWorkflow
from backend.services.academics.offer_mutation import Mutation
from backend.services.academics import offer_records as records
from backend.services.academics import hr_appointments
from backend.services.academics.offer_records import require

api = APIRouter(prefix="/api/hiring", tags=["Hiring"])


@api.get("/course/{site_id}/navigation")
def instructor_navigation(
    site_id: int,
    subject: User = Depends(registered_user),
    flow: OfferWorkflow = Depends(),
    hiring: HiringService = Depends(),
) -> schema.HiringNavigation:
    """Return permitted hiring tabs and the course enrollment for roster viewers."""
    site = flow.get(CourseSiteEntity, site_id)
    uses_offers = site.term.hiring_offers_enabled
    instructor = hiring._is_instructor(subject, site)
    preferences, _ = hiring.preference_permissions(subject, site, instructor)
    if not (
        instructor
        or (uses_offers and flow.permissions.check(subject, "hiring.admin", "*"))
        or flow.permissions.check(
            subject, "hiring.get_assignments", f"course_site/{site_id}"
        )
    ):
        require(preferences, "You do not have hiring access for this course.", 403)
        return schema.HiringNavigation(
            can_view_preferences=True,
            has_assignments=False,
            has_active=False,
            roster=None,
        )
    visible = select(Assignment.id).where(Assignment.course_site_id == site_id)
    if uses_offers:
        at = records.now()
        visible = visible.join(
            IssuedOfferEntity,
            (IssuedOfferEntity.assignment_id == Assignment.id)
            & (IssuedOfferEntity.version == Assignment.offer_version),
        )
        active = visible.where(
            or_(
                Assignment.ends_on.is_(None),
                Assignment.ends_on > at.astimezone(records.EASTERN).date(),
            ),
            or_(Assignment.status.in_(records.HIRED), records.pending_offer(at)),
        )
    else:
        visible = visible.where(Assignment.status == records.Status.FINAL)
        active = visible
    has_any, has_active, enrollment = flow.db.execute(
        select(
            visible.exists(),
            active.exists(),
            func.coalesce(func.sum(SectionEntity.enrolled), 0),
        ).where(SectionEntity.course_site_id == site_id)
    ).one()
    return schema.HiringNavigation(
        can_view_preferences=preferences,
        has_assignments=has_any,
        has_active=has_active,
        roster=schema.RosterCourse(
            title=site.title,
            term_name=site.term.name,
            uses_offers=uses_offers,
            staffing=course_staffing_target(enrollment),
        ),
    )


@api.get("/offers/mine/summary")
def my_offer_summary(
    subject: User = Depends(registered_user), flow: OfferWorkflow = Depends()
) -> schema.OfferCounts:
    """Count each personal appointment once across all semesters."""
    query = records.current_issued_offers(subject.id).with_only_columns(
        func.count(Assignment.id),
        func.count(Assignment.id).filter(records.pending_offer(records.now())),
    )
    total, pending = flow.db.execute(query).one()
    return {"pending": pending, "historical": total - pending}


@api.get("/offers/mine")
def mine(
    term_id: str | None = None,
    pending_only: bool = False,
    subject: User = Depends(registered_user),
    flow: OfferWorkflow = Depends(),
) -> list[schema.StudentOffer]:
    """Read the assignee's issued offers across enabled terms or just one term."""
    at = records.now()
    query = records.current_issued_offers(subject.id).options(
        selectinload(Assignment.offers), joinedload(Assignment.term)
    )
    if term_id is not None:
        query = query.where(Assignment.term_id == term_id)
    pending = records.pending_offer(at)
    if pending_only:
        query = query.where(pending)
    query = query.order_by(pending.desc(), case((pending, IssuedOfferEntity.deadline)))
    return records.views(
        flow.db, flow.db.scalars(query.order_by(Assignment.id)), "student", at
    )


@api.get("/admin/student/{pid}/identity")
def lookup_pid(
    pid: int, subject: User = Depends(registered_user), flow: OfferWorkflow = Depends()
) -> schema.StudentIdentity | None:
    """Resolve the exact PID for the coordinator to verify before choosing the student."""
    flow.enforce(subject, "hiring.admin")
    person = flow.db.scalar(select(UserEntity).where(UserEntity.pid == pid))
    return (
        schema.StudentIdentity(
            id=person.id, name=person.full_name(), email=person.email
        )
        if person
        else None
    )


@api.get("/admin/{term_id}/student/{user_id}/assignments")
def active_placements(
    term_id: str,
    user_id: int,
    subject: User = Depends(registered_user),
    flow: OfferWorkflow = Depends(),
) -> list[schema.StaffPlacement]:
    """Include manual and application-backed placements in staffing decisions."""
    flow.enforce(subject, "hiring.admin")
    flow.require_offer_term(term_id)
    at = records.now()
    rows = flow.db.scalars(
        select(Assignment)
        .options(selectinload(Assignment.offers), joinedload(Assignment.user))
        .where(Assignment.term_id == term_id, Assignment.user_id == user_id)
        .order_by(Assignment.id)
    )
    return records.views(
        flow.db,
        (r for r in rows if records.state(r, at) in records.ACTIVE),
        "admin",
        at,
    )


@api.put("/admin/{term_id}/settings")
def settings(
    term_id: str,
    body: CycleSettings,
    subject: User = Depends(registered_user),
    flow: OfferWorkflow = Depends(),
) -> CycleSettings:
    """Set the default for future publications in this enabled term."""
    flow.enforce(subject, "hiring.admin")
    term = flow.require_offer_term(term_id, lock="exclusive")
    term.hiring_deadline = body.default_deadline
    flow.db.commit()
    return body


@api.get("/admin/{term_id}/automatic-assignment")
def preview_automatic_assignment(
    term_id: str,
    subject: User = Depends(registered_user),
    flow: OfferWorkflow = Depends(),
) -> schema.AutomaticAssignmentResult:
    """Preview the preferred applicants that fit the selected term's remaining course coverage."""
    return flow.preview_automatic_assignment(subject, term_id)


@api.post("/admin/{term_id}/automatic-assignment")
def apply_automatic_assignment(
    term_id: str,
    body: Command,
    subject: User = Depends(registered_user),
    flow: OfferWorkflow = Depends(),
) -> schema.AutomaticAssignmentResult:
    """Create private drafts from current preferences and return the assignments created."""
    return flow.apply_automatic_assignment(subject, term_id, body)


@api.get("/admin/{term_id}/release-drafts")
def draft_release_preview(
    term_id: str,
    subject: User = Depends(registered_user),
    flow: OfferWorkflow = Depends(),
) -> DraftReleasePreview:
    """Preview the assignments and default deadline for a term-wide offer release."""
    return flow.draft_release_preview(subject, term_id)


@api.post("/admin/{term_id}/release-drafts")
def release_drafts(
    term_id: str,
    body: ReleaseDrafts,
    subject: User = Depends(registered_user),
    flow: OfferWorkflow = Depends(),
) -> ReleasedDrafts:
    """Release all reviewed drafts in this term with one response deadline."""
    return flow.release_drafts(subject, term_id, body)


@api.patch("/assignment/{row_id}/draft")
def edit(
    row_id: int,
    body: EditDraft,
    subject: User = Depends(registered_user),
    flow: OfferWorkflow = Depends(),
) -> schema.CommandResult:
    """Update the hiring level on the current version of an unissued coordinator draft."""
    return flow.edit_draft(subject, row_id, body)


@api.post("/assignment/{row_id}/actions")
def act(
    row_id: int,
    body: Action,
    subject: User = Depends(registered_user),
    flow: OfferWorkflow = Depends(),
) -> schema.CommandResult:
    """Apply a coordinator or HR action to the appointment version the caller reviewed."""
    return flow.act(subject, row_id, body)


@api.put("/offers/{offer_id}/decision")
def decide(
    offer_id: int,
    body: Decision,
    subject: User = Depends(registered_user),
    flow: OfferWorkflow = Depends(),
) -> schema.DecisionResult:
    """Record the signed-in student’s final response and the terms of their issued offer."""
    return flow.decision(subject, offer_id, body)


@api.patch("/assignment/{row_id}/onboarding")
def onboarding(
    row_id: int,
    body: Onboarding,
    subject: User = Depends(registered_user),
    flow: OfferWorkflow = Depends(),
) -> schema.CommandResult:
    """Save the submitted payroll fields for an accepted paid appointment."""
    return flow.onboarding(subject, row_id, body)


def bulk_updates(
    term_id: str,
    items: Sequence[PayrollEdit | Invitation | ExistingI9Confirmation],
    subject: User,
    flow: OfferWorkflow,
) -> list[schema.CommandResult | schema.AppointmentError]:
    """Each successful entry commits independently and replays with its own command key."""
    flow.enforce(subject, "hiring.onboarding")
    flow.require_offer_term(term_id)
    require(0 < len(items) <= 500, "Choose between 1 and 500 appointments.", 422)
    ids = {item.id for item in items}
    require(len(ids) == len(items), "Choose each appointment once.", 422)
    allowed = set(
        flow.db.scalars(
            select(Assignment.id).where(
                Assignment.term_id == term_id,
                Assignment.id.in_(ids),
                Assignment.status.in_(records.HIRED),
            )
        )
    )
    results: list[schema.CommandResult | schema.AppointmentError] = []
    for item in items:
        try:
            require(item.id in allowed, "Appointment not found in this term.", 404)
            fields = item.model_dump(exclude={"id"}, exclude_unset=True)
            if isinstance(item, PayrollEdit):
                result = flow.onboarding(subject, item.id, Onboarding(**fields))
            else:
                result = flow.act(
                    subject,
                    item.id,
                    Action(
                        **fields,
                        action="Confirm existing I-9"
                        if isinstance(item, ExistingI9Confirmation)
                        else "Initiate I-9",
                    ),
                )
            results.append(result)
        except HTTPException as exc:
            flow.db.rollback()
            results.append(
                schema.AppointmentError(
                    id=item.id, error=exc.detail, code=exc.status_code
                )
            )
    return results


@api.get("/hr/{term_id}/i9-date-defaults", response_model=I9DateDefaults)
def i9_date_defaults(
    term_id: str,
    subject: User = Depends(registered_user),
    flow: OfferWorkflow = Depends(),
) -> I9DateDefaults:
    """Return the most recent first paid workday and explicit Section 2 deadline entered for this term."""
    return I9DateDefaults.model_validate(flow.i9_date_defaults(subject, term_id))


@api.post("/hr/{term_id}/payroll-edits")
def bulk_payroll(
    term_id: str,
    body: list[PayrollEdit],
    subject: User = Depends(registered_user),
    flow: OfferWorkflow = Depends(),
) -> list[schema.CommandResult | schema.AppointmentError]:
    """Save HR payroll edits and report success or failure for each selected appointment."""
    return bulk_updates(term_id, body, subject, flow)


@api.post("/hr/{term_id}/invitations")
def bulk_invitations(
    term_id: str,
    body: list[Invitation],
    subject: User = Depends(registered_user),
    flow: OfferWorkflow = Depends(),
) -> list[schema.CommandResult | schema.AppointmentError]:
    """Initiate I-9 processing for selected paid hires and return an outcome for each request."""
    return bulk_updates(term_id, body, subject, flow)


@api.post("/hr/{term_id}/existing-i9-confirmations")
def bulk_existing_i9(
    term_id: str,
    body: list[ExistingI9Confirmation],
    subject: User = Depends(registered_user),
    flow: OfferWorkflow = Depends(),
) -> list[schema.CommandResult | schema.AppointmentError]:
    """Confirm an existing I-9 for each selected student and their covered paid appointments."""
    return bulk_updates(term_id, body, subject, flow)


@api.get("/assignment/{row_id}/history")
def history(
    row_id: int,
    subject: User = Depends(registered_user),
    flow: OfferWorkflow = Depends(),
) -> schema.AssignmentHistory:
    """The instructor projection contains only milestones for this released course assignment."""
    hr = flow.permissions.check(subject, "hiring.onboarding", "*")
    lead = flow.permissions.check(subject, "hiring.admin", "*")
    row = flow.db.get(Assignment, row_id)
    staff = lead or (hr and row is not None and row.status in records.HIRED)
    instructor = (
        not staff
        and row is not None
        and row.offer_version > 0
        and HiringService(flow.db, flow.permissions)._is_instructor(
            subject, row.course_site
        )
    )
    require(staff or instructor, "This assignment history is restricted.", 403)
    if row is None:
        raise HTTPException(404, "Record not found.")
    flow.require_offer_term(row.term_id)
    events = flow.db.scalars(
        select(Event)
        .where(Event.assignment_id == row_id)
        .options(joinedload(Event.actor))
        .order_by(Event.recorded_at, Event.id)
    )
    history: list[schema.HistoryEvent] = []
    for event in events:
        details = dict(event.details)
        if instructor:
            if event.action not in records.INSTRUCTOR_HISTORY:
                continue
            details = {
                key: details[key]
                for key in (
                    "effective_on",
                    "last_working_on",
                    "deadline",
                    "follow_up_on",
                    "case_status",
                )
                if details.get(key) is not None
            }
        elif not hr:
            details.pop("notes", None)
        if event.action in {"Change Hiring Level", "Reassign Course"}:
            field = "course" if event.action == "Reassign Course" else "level"
            for source, prefix in (
                ("before_terms", "previous"),
                ("updated_terms", "new"),
            ):
                snapshot = event.details.get(source)
                if isinstance(snapshot, dict):
                    details[f"{prefix}_{field}"] = snapshot.get(field)
        history.append(
            schema.HistoryEvent(
                id=event.id,
                action=event.action,
                actor=event.actor.full_name() if event.actor else "System",
                at=event.recorded_at,
                previous=records.status_label(event.prior_status),
                status=records.status_label(event.new_status),
                offer_id=event.offer_id,
                details=details,
            )
        )

    def visible_terms(
        terms: schema.OfferTerms,
    ) -> schema.OfferTerms | schema.InstructorHistoryTerms:
        if not instructor:
            return terms
        return schema.InstructorHistoryTerms(
            course=terms["course"],
            level=terms["level"],
            credit=terms["credit"],
            compensation=terms["compensation"],
            load=terms["load"],
        )

    versions: list[schema.OfferVersion] = []
    for offer in row.offers:
        version = schema.OfferVersion(
            id=offer.id,
            version=offer.version,
            issued_at=offer.issued_at,
            initial_deadline=offer.initial_deadline,
            deadline=offer.deadline,
            terms=visible_terms(offer.terms),
            decision_terms=visible_terms(offer.decision_terms or offer.terms)
            if offer.decision
            else None,
            decision=offer.decision,
            decided_at=offer.decided_at,
        )
        if not instructor:
            version["issued_by"] = offer.issued_by
        versions.append(version)
    at = records.now()
    fact = records.term_i9(flow.db, row)
    terms = records.terms(row)
    status = records.state(row, at)
    summary = records.view(row, "instructor", at, fact)
    stage = None
    if status in records.HIRED and not terms["credit"]:
        if fact:
            stage = fact.stage
        elif status != records.Status.COMPLETED:
            stage = records.NEEDS_REVIEW
    return schema.AssignmentHistory(
        events=history,
        versions=versions,
        student=summary["student"],
        course=terms["course"],
        i9_stage=stage,
        level=summary["level"],
        status=summary["status"],
        cleared_to_start=summary["cleared_to_start"],
        ends_on=row.ends_on,
    )


@api.get("/hr/{term_id}/work-counts")
def hr_work_counts(
    term_id: str,
    subject: User = Depends(registered_user),
    flow: OfferWorkflow = Depends(),
) -> schema.HRWorkCounts:
    """Return term-wide outstanding counts for the HR onboarding tabs."""
    return hr_appointments.work_counts(flow, subject, term_id)


@api.get("/hr/changes")
def changes(
    term_id: str,
    status: str = "Open,Acknowledged",
    subject: User = Depends(registered_user),
    flow: OfferWorkflow = Depends(),
) -> schema.PayrollQueue:
    """List payroll instructions in the requested term and case statuses for an authorized reviewer."""
    hr = flow.permissions.check(subject, "hiring.onboarding", "*")
    lead = flow.permissions.check(subject, "hiring.admin", "*")
    require(hr or lead, "Hiring or paid-onboarding access is required.", 403)
    allowed = {s.strip().lower() for s in status.split(",")}
    items = flow.payroll.list(term_id, records.now())
    if subject.id is None:
        raise HTTPException(401, "A registered user is required.")
    return schema.PayrollQueue(
        hr=hr,
        lead=lead,
        actor_id=subject.id,
        items=[c for c in items if not status or c["case_status"].lower() in allowed],
    )


@api.post("/hr/changes/{case_id}/actions")
def change_action(
    case_id: int,
    body: CaseAction,
    subject: User = Depends(registered_user),
    flow: OfferWorkflow = Depends(),
) -> schema.CommandResult:
    """Record HR ownership, follow-up or resolution for the current revision of a payroll case."""
    flow.enforce(subject, "hiring.onboarding")
    mutation = Mutation(flow.db, subject, f"case/{case_id}", body)
    if mutation.result:
        return mutation.result
    case = flow.get(Change, case_id)
    # Consistent lock order with lead corrections.
    row = flow.get(Assignment, case.assignment_id, True)
    flow.require_offer_term(row.term_id)
    case = flow.get(Change, case_id, True)
    return flow.payroll.act(subject, case, body, mutation, row)


def list_rows[T: (schema.RosterAssignment, schema.StaffPlacement)](
    rows: list[T],
    status: str,
    search: str,
    fields: Callable[[T], Sequence[str]],
) -> list[T]:
    status = records.status_label(status)
    needle = search.strip().casefold()
    return [
        item
        for item in rows
        if (not status or item["status"] == status)
        and needle in " ".join(fields(item)).casefold()
    ]


def roster_rows(
    flow: OfferWorkflow,
    service: HiringService,
    subject: User,
    site: CourseSiteEntity,
    status: str,
    search: str,
) -> list[schema.RosterAssignment]:
    can_read_history = service._is_instructor(subject, site) or flow.permissions.check(
        subject, "hiring.admin", "*"
    )
    if not can_read_history:
        flow.permissions.enforce(
            subject, "hiring.get_assignments", f"course_site/{site.id}"
        )
    query = select(Assignment).where(
        Assignment.course_site_id == site.id, Assignment.offer_version > 0
    )
    query = query.options(
        selectinload(Assignment.offers), joinedload(Assignment.user)
    ).order_by(Assignment.id)
    rows = list_rows(
        records.views(flow.db, flow.db.scalars(query), "instructor", records.now()),
        status,
        search,
        lambda row: (row["student"], row["onyen"], row["email"], row["level"]),
    )
    for row in rows:
        row["history_available"] = can_read_history
        if not can_read_history:
            row.pop("i9_stage", None)
    return records.course_assignments(rows)


def staff_rows(
    flow: OfferWorkflow, subject: User, term: str, status: str, search: str
) -> list[schema.StaffPlacement]:
    hr = flow.permissions.check(subject, "hiring.onboarding", "*")
    if not hr:
        flow.enforce(subject, "hiring.summary")
    query = select(Assignment).where(
        Assignment.term_id == term, Assignment.status.in_(records.HIRED)
    )
    query = query.options(
        selectinload(Assignment.offers), joinedload(Assignment.user)
    ).order_by(Assignment.id)
    return list_rows(
        records.views(
            flow.db, flow.db.scalars(query), "hr" if hr else "summary", records.now()
        ),
        status,
        search,
        lambda row: (
            row["terms"]["student"],
            row["terms"]["course"],
            row["terms"]["level"],
        ),
    )


def page[T](rows: list[T], params: PaginationParams) -> schema.Page[T]:
    require(params.page >= 0 and 0 < params.page_size, "Invalid pagination.", 422)
    start = params.page * params.page_size
    return schema.Page(
        items=rows[start : start + params.page_size], length=len(rows), params=params
    )


def escape_spreadsheet_formula(value: str) -> str:
    """Keep user-controlled CSV cells from being evaluated as formulas."""
    return (
        f"'{value}"
        if value.startswith(("=", "+", "-", "@", "\t", "\r", "\n"))
        else value
    )


def csv_download(
    fields: Sequence[str], rows: Iterable[Mapping[str, object]]
) -> Response:
    output = io.StringIO()
    writer = csv.DictWriter(output, fieldnames=fields, extrasaction="ignore")
    writer.writeheader()
    for row in rows:
        writer.writerow(
            {
                k: escape_spreadsheet_formula(str(row[k]))
                if row.get(k) is not None
                else ""
                for k in fields
            }
        )
    return Response(
        output.getvalue(),
        media_type="text/csv",
        headers={"Content-Disposition": "attachment; filename=hiring-assignments.csv"},
    )
