"""API for the term-scoped offer, receipt and HR workflow."""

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
from backend.models.user import User
from backend.models.academics.hiring.offer_workflow import (
    Action,
    CaseAction,
    CycleSettings,
    Decision,
    EditDraft,
    Onboarding,
    PayrollEdit,
    Invitation,
    I9DateDefaults,
)
from backend.services.academics.hiring import HiringService
from backend.services.academics.offer_workflow import OfferWorkflow, Mutation
from backend.services.academics import offer_records as records
from backend.services.academics.offer_records import require

api = APIRouter(prefix="/api/hiring", tags=["Hiring"])


@api.get("/course/{site_id}/navigation")
def instructor_navigation(
    site_id: int,
    subject: User = Depends(registered_user),
    flow: OfferWorkflow = Depends(),
    hiring: HiringService = Depends(),
):
    from backend.entities.office_hours import CourseSiteEntity

    site = flow.get(CourseSiteEntity, site_id)
    uses_offers = site.term.hiring_cycle is not None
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
        return dict(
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
    has_any, has_active = flow.db.execute(
        select(visible.exists(), active.exists())
    ).one()
    return dict(
        can_view_preferences=preferences,
        has_assignments=has_any,
        has_active=has_active,
        roster=dict(
            title=site.title, term_name=site.term.name, uses_offers=uses_offers
        ),
    )


@api.get("/offers/mine/summary")
def my_offer_summary(
    subject: User = Depends(registered_user), flow: OfferWorkflow = Depends()
) -> dict[str, int]:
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
):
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
):
    """Resolve the exact PID for the coordinator to verify before choosing the student."""
    flow.enforce(subject, "hiring.admin")
    person = flow.db.scalar(select(UserEntity).where(UserEntity.pid == pid))
    return (
        dict(id=person.id, name=person.full_name(), email=person.email)
        if person
        else None
    )


@api.get("/admin/{term_id}/student/{user_id}/assignments")
def active_placements(
    term_id: str,
    user_id: int,
    subject: User = Depends(registered_user),
    flow: OfferWorkflow = Depends(),
):
    """Include manual and application-backed placements in staffing decisions."""
    flow.enforce(subject, "hiring.admin")
    flow.cycle(term_id)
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
):
    """Set the default for future publications in this enabled term."""
    flow.enforce(subject, "hiring.admin")
    cycle = flow.cycle(term_id)
    cycle.default_deadline = body.default_deadline
    flow.db.commit()
    return body


@api.patch("/assignment/{row_id}/draft")
def edit(
    row_id: int,
    body: EditDraft,
    subject: User = Depends(registered_user),
    flow: OfferWorkflow = Depends(),
):
    return flow.edit_draft(subject, row_id, body)


@api.post("/assignment/{row_id}/actions")
def act(
    row_id: int,
    body: Action,
    subject: User = Depends(registered_user),
    flow: OfferWorkflow = Depends(),
):
    return flow.act(subject, row_id, body)


@api.put("/offers/{offer_id}/decision")
def decide(
    offer_id: int,
    body: Decision,
    subject: User = Depends(registered_user),
    flow: OfferWorkflow = Depends(),
):
    return flow.decision(subject, offer_id, body)


@api.patch("/assignment/{row_id}/onboarding")
def onboarding(
    row_id: int,
    body: Onboarding,
    subject: User = Depends(registered_user),
    flow: OfferWorkflow = Depends(),
):
    return flow.onboarding(subject, row_id, body)


def bulk_updates(term_id, items, subject, flow, invite=False):
    """Each successful entry commits independently and replays with its own command key."""
    flow.enforce(subject, "hiring.onboarding")
    flow.cycle(term_id)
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
    results = []
    for item in items:
        try:
            require(item.id in allowed, "Appointment not found in this term.", 404)
            fields = item.model_dump(exclude={"id"}, exclude_unset=True)
            if invite:
                result = flow.act(
                    subject, item.id, Action(**fields, action="Initiate I-9")
                )
            else:
                result = flow.onboarding(subject, item.id, Onboarding(**fields))
            results.append(result)
        except HTTPException as exc:
            flow.db.rollback()
            results.append(dict(id=item.id, error=exc.detail, code=exc.status_code))
    return results


@api.get("/hr/{term_id}/i9-date-defaults", response_model=I9DateDefaults)
def i9_date_defaults(
    term_id: str,
    subject: User = Depends(registered_user),
    flow: OfferWorkflow = Depends(),
):
    return flow.i9_date_defaults(subject, term_id)


@api.post("/hr/{term_id}/payroll-edits")
def bulk_payroll(
    term_id: str,
    body: list[PayrollEdit],
    subject: User = Depends(registered_user),
    flow: OfferWorkflow = Depends(),
):
    return bulk_updates(term_id, body, subject, flow)


@api.post("/hr/{term_id}/invitations")
def bulk_invitations(
    term_id: str,
    body: list[Invitation],
    subject: User = Depends(registered_user),
    flow: OfferWorkflow = Depends(),
):
    return bulk_updates(term_id, body, subject, flow, invite=True)


@api.get("/assignment/{row_id}/history")
def history(
    row_id: int,
    subject: User = Depends(registered_user),
    flow: OfferWorkflow = Depends(),
):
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
    require(row is not None, "Record not found.", 404)
    flow.cycle(row.term_id)
    events = flow.db.scalars(
        select(Event)
        .where(Event.assignment_id == row_id)
        .options(joinedload(Event.actor))
        .order_by(Event.recorded_at, Event.id)
    )
    history = []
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
            if event.action == "Change Hiring Level":
                details["previous_level"] = event.details.get("before_terms", {}).get(
                    "level"
                )
                details["new_level"] = event.details.get("updated_terms", {}).get(
                    "level"
                )
        elif not hr:
            details.pop("notes", None)
        history.append(
            dict(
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
    versions = [
        dict(
            id=o.id,
            version=o.version,
            issued_at=o.issued_at,
            issued_by=o.issued_by,
            initial_deadline=o.initial_deadline,
            deadline=o.deadline,
            terms=o.terms,
            decision_terms=(o.decision_terms or o.terms) if o.decision else None,
            decision=o.decision,
            decided_at=o.decided_at,
        )
        for o in row.offers
    ]
    if instructor:
        for version in versions:
            version.pop("issued_by")
            for key in ("terms", "decision_terms"):
                if version[key]:
                    version[key] = {
                        field: version[key].get(field)
                        for field in (
                            "course",
                            "level",
                            "credit",
                            "compensation",
                            "load",
                        )
                    }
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
    return dict(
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


@api.get("/hr/changes")
def changes(
    term_id: str,
    status: str = "Open,Acknowledged",
    subject: User = Depends(registered_user),
    flow: OfferWorkflow = Depends(),
):
    hr = flow.permissions.check(subject, "hiring.onboarding", "*")
    lead = flow.permissions.check(subject, "hiring.admin", "*")
    require(hr or lead, "Hiring or paid-onboarding access is required.", 403)
    allowed = {s.strip().lower() for s in status.split(",")}
    items = flow.payroll.list(term_id, records.now())
    return dict(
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
):
    flow.enforce(subject, "hiring.onboarding")
    mutation = Mutation(flow.db, subject, f"case/{case_id}", body)
    if mutation.result:
        return mutation.result
    case = flow.get(Change, case_id)
    # Consistent lock order with lead corrections.
    row = flow.get(Assignment, case.assignment_id, True)
    flow.cycle(row.term_id)
    case = flow.get(Change, case_id, True)
    return flow.payroll.act(subject, case, body, mutation, row)


def list_rows(flow, query, audience, status, search):
    at = records.now()
    rows = []
    status = records.status_label(status)
    query = query.options(
        selectinload(Assignment.offers), joinedload(Assignment.user)
    ).order_by(Assignment.id)
    for item in records.views(flow.db, flow.db.scalars(query), audience, at):
        if status and item["status"] != status:
            continue
        if audience == "instructor":
            fields = [item[k] for k in ("student", "onyen", "email", "level")]
        else:
            fields = [item["terms"][k] for k in ("student", "course", "level")]
        if search.strip().casefold() in " ".join(fields).casefold():
            rows.append(item)
    return rows


def roster_rows(flow, service, subject, site, status, search):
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
    rows = list_rows(flow, query, "instructor", status, search)
    for row in rows:
        row["history_available"] = can_read_history
        if not can_read_history:
            row.pop("i9_stage", None)
    return records.course_assignments(rows)


def staff_rows(flow, subject, term, status, search):
    hr = flow.permissions.check(subject, "hiring.onboarding", "*")
    if not hr:
        flow.enforce(subject, "hiring.summary")
    query = select(Assignment).where(
        Assignment.term_id == term, Assignment.status.in_(records.HIRED)
    )
    return list_rows(flow, query, "hr" if hr else "summary", status, search)


def page(rows, params):
    require(params.page >= 0 and 0 < params.page_size, "Invalid pagination.", 422)
    start = params.page * params.page_size
    return dict(
        items=rows[start : start + params.page_size], length=len(rows), params=params
    )


def csv_download(fields, rows):
    from .hiring import _escape_spreadsheet_formula

    output = io.StringIO()
    writer = csv.DictWriter(output, fieldnames=fields, extrasaction="ignore")
    writer.writeheader()
    for row in rows:
        writer.writerow(
            {
                k: _escape_spreadsheet_formula(str(row[k]))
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
