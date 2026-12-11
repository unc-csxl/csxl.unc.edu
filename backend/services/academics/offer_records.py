"""Common projections of an assignment for staff, its owner and its course roster."""

from collections.abc import Iterable, Sequence
from datetime import date, datetime, timezone, timedelta
from decimal import Decimal
from zoneinfo import ZoneInfo
from typing import Literal, overload

from fastapi import HTTPException
from sqlalchemy import ColumnElement, Select, func, select
from sqlalchemy.orm import Session

from backend.entities import HiringAssignmentEntity as Assignment
from backend.entities import HiringLevelEntity, IssuedOfferEntity, TermI9Entity
from backend.entities.office_hours import CourseSiteEntity
from backend.models.academics.hiring import offer_responses as schema
from backend.models.academics.hiring.hiring_assignment import (
    HiringAssignmentStatus as Status,
)
from backend.models.roster_role import RosterRole
from backend.models.academics.hiring.offer_workflow import PendingTAOffer
from backend.services.exceptions import PERMISSION_DENIED_HEADERS

EASTERN = ZoneInfo("America/New_York")
ACTIVE = {Status.DRAFT, Status.SENT, Status.ACCEPTED, Status.AWAITING, Status.COMPLETED}
HIRED = {Status.ACCEPTED, Status.AWAITING, Status.COMPLETED}
REOPENABLE = {Status.DECLINED, Status.EXPIRED, Status.WITHDRAWN}
NEEDS_REVIEW = "Needs review"
INVITED = "Invitation sent"
SIGNED = "Section 1 signed"
CERTIFIED = "Section 2 certified"
ON_FILE = "Existing I-9 confirmed"
FINISHED_I9 = {CERTIFIED, ON_FILE}
I9_ACTIONS = {
    "Initiate I-9": INVITED,
    "Record Section 1 signed": SIGNED,
    "Record Section 2 certified": CERTIFIED,
    "Confirm existing I-9": ON_FILE,
}
PAID_ACTIONS = {
    *I9_ACTIONS,
    "Update I-9 dates",
    "Initiate I-9",
    "Verify term I-9",
    "Complete paid hiring",
    "Record HR start",
}


INSTRUCTOR_HISTORY = {
    "Send",
    "Reopen",
    "Withdraw",
    "Expire",
    "Extend",
    "Accept",
    "Decline",
    "Change Hiring Level",
    "Reassign Course",
    "Record HR start",
    "Initiate I-9",
    "Await term I-9",
    "Join shared I-9",
    "Record Section 1 signed",
    "Record Section 2 certified",
    "Verify term I-9",
    "Confirm existing I-9",
    "Complete from term I-9",
    "Complete paid hiring",
    "Finalize credit",
    "Report resignation",
    "Authorize end",
    "Claim",
    "Resolve",
    "Set follow-up",
    "Mark as Processed",
    "Acknowledge course change",
    "Report change",
    "Withdraw request",
}


def now() -> datetime:
    return datetime.now(timezone.utc)


def require(condition: object, detail: str, code: int = 409) -> None:
    if not condition:
        raise HTTPException(
            code, detail, headers=PERMISSION_DENIED_HEADERS if code == 403 else None
        )


def status_label(value: str) -> str:
    """Render historical event and replay labels using the current vocabulary."""
    return Status.SENT.value if value == "Offer Sent" else value


def current_issued_offers(subject_id: int | None) -> Select[tuple[Assignment]]:
    return (
        select(Assignment)
        .join(
            IssuedOfferEntity,
            (IssuedOfferEntity.assignment_id == Assignment.id)
            & (IssuedOfferEntity.version == Assignment.offer_version),
        )
        .where(Assignment.user_id == subject_id)
    )


def pending_offer(at: datetime) -> ColumnElement[bool]:
    return (Assignment.status == Status.SENT) & (IssuedOfferEntity.deadline > at)


def pending_notices(session: Session, user_id: int | None) -> list[PendingTAOffer]:
    """Project only home banner fields, ordered by the first response due."""
    query = (
        current_issued_offers(user_id)
        .with_only_columns(
            Assignment.id,
            func.coalesce(
                IssuedOfferEntity.updated_terms["course"].as_string(),
                IssuedOfferEntity.terms["course"].as_string(),
            ).label("course"),
            IssuedOfferEntity.deadline,
        )
        .where(pending_offer(now()))
        .order_by(IssuedOfferEntity.deadline, Assignment.id)
    )
    return [
        PendingTAOffer.model_validate(row) for row in session.execute(query).mappings()
    ]


def current_offer(row: Assignment) -> IssuedOfferEntity | None:
    return row.offers[-1] if row.offers else None


def issued_offer(row: Assignment) -> IssuedOfferEntity:
    offer = current_offer(row)
    if offer is None:
        raise HTTPException(409, "This assignment has no issued offer.")
    return offer


def state(row: Assignment, at: datetime) -> Status:
    if row.ends_on and row.ends_on <= at.astimezone(EASTERN).date():
        return Status.ENDED
    if row.status == Status.SENT and issued_offer(row).deadline <= at:
        return Status.EXPIRED
    return row.status


def level_terms(level: HiringLevelEntity) -> schema.LevelTerms:
    return schema.LevelTerms(
        level=level.title,
        level_id=level.id,
        compensation=str(Decimal(str(level.salary)).quantize(Decimal(".01"))),
        credit=level.course_credit,
        classification=level.classification.value,
        load=level.load,
    )


def course_terms(site: CourseSiteEntity) -> schema.CourseTerms:
    """Snapshot the course and instructor contacts for this course site."""
    instructors = {
        member.user.id: member.user
        for section in site.sections
        for member in section.staff
        if member.member_role == RosterRole.INSTRUCTOR
    }
    courses = sorted(
        {f"{s.course.subject_code} {s.course.number}" for s in site.sections}
    )
    return schema.CourseTerms(
        course=" / ".join(courses) or site.title,
        instructors=[
            schema.OfferContact(name=u.full_name(), email=u.email)
            for u in sorted(instructors.values(), key=lambda u: u.id)
        ],
    )


def require_instructor_contact(terms: schema.CourseTerms) -> None:
    """Require reachable instructors when issuing or reassigning an offer."""
    require(
        terms["instructors"] and all(i["email"] for i in terms["instructors"]),
        f"Assign an instructor with a contact email to {terms['course']} before issuing the offer.",
        422,
    )


def draft_terms(row: Assignment) -> schema.OfferTerms:
    return schema.OfferTerms(
        student=row.user.full_name(),
        **course_terms(row.course_site),
        **level_terms(row.hiring_level),
    )


def terms(row: Assignment) -> schema.OfferTerms:
    offer = current_offer(row)
    return (offer.updated_terms or offer.terms) if offer else draft_terms(row)


def term_i9(session: Session, row: Assignment) -> TermI9Entity | None:
    return session.get(TermI9Entity, row.i9_record_id) if row.i9_record_id else None


def allowed(
    row: Assignment,
    audience: schema.Audience,
    status: Status,
    stage: str | None,
    credit: bool,
) -> list[str]:
    if audience == "student":
        return ["Accept", "Decline"] if status == Status.SENT else []
    if audience == "admin":
        if status == Status.DRAFT:
            return ["Edit Draft", "Send", "Delete Draft"]
        if status == Status.SENT:
            return ["Change Hiring Level", "Reassign Course", "Extend", "Withdraw"]
        if status in REOPENABLE:
            return ["Reopen"]
        if status in HIRED:
            if row.ends_on:
                return ["Change Hiring Level", "Reassign Course"]
            choices = ["Change Hiring Level", "Reassign Course", "Report resignation"]
            if credit and status == Status.ACCEPTED:
                choices.insert(0, "Finalize credit")
            return choices
    if audience == "hr" and status in HIRED and not credit:
        choices = []
        if not row.hr_started_at:
            choices.append("Record HR start")
        if status != Status.COMPLETED:
            if stage == NEEDS_REVIEW:
                choices.extend(["Initiate I-9", "Confirm existing I-9"])
            elif stage == INVITED:
                choices.append("Record Section 1 signed")
            elif stage == SIGNED:
                choices.append("Record Section 2 certified")
            elif stage in FINISHED_I9:
                choices.append("Complete paid hiring")
            if stage in {INVITED, SIGNED}:
                choices.append("Update I-9 dates")
        choices.append("Edit onboarding")
        return choices
    return []


def status_fields(
    row: Assignment, status: Status, offered: IssuedOfferEntity | None = None
) -> schema.AssignmentStatusFields:
    offered = offered or current_offer(row)
    deadline = (
        offered.deadline
        if offered and status in {Status.SENT, Status.EXPIRED}
        else None
    )
    return schema.AssignmentStatusFields(
        id=row.id,
        user_id=row.user_id,
        course_site_id=row.course_site_id,
        revision=row.revision
        + int(status == Status.EXPIRED and row.status == Status.SENT),
        status=status.value,
        offer_id=offered.id if offered else None,
        version=row.offer_version,
        deadline=deadline,
        ends_on=row.ends_on,
    )


@overload
def views(
    session: Session,
    rows: Iterable[Assignment],
    audience: Literal["student"],
    at: datetime,
) -> list[schema.StudentOffer]: ...
@overload
def views(
    session: Session,
    rows: Iterable[Assignment],
    audience: schema.StaffAudience,
    at: datetime,
) -> list[schema.StaffPlacement]: ...
@overload
def views(
    session: Session,
    rows: Iterable[Assignment],
    audience: Literal["instructor"],
    at: datetime,
) -> list[schema.RosterAssignment]: ...
def views(
    session: Session,
    rows: Iterable[Assignment],
    audience: schema.Audience,
    at: datetime,
) -> Sequence[schema.StudentOffer | schema.StaffPlacement | schema.RosterAssignment]:
    """Read shared I-9 facts once for the authorized student/term pairs in this result."""
    rows = list(rows)
    ids = {r.i9_record_id for r in rows if r.i9_record_id is not None}
    facts = (
        {
            f.id: f
            for f in session.scalars(
                select(TermI9Entity).where(TermI9Entity.id.in_(ids))
            )
        }
        if ids
        else {}
    )
    return [
        view(
            row,
            audience,
            at,
            facts.get(row.i9_record_id) if row.i9_record_id is not None else None,
        )
        for row in rows
    ]


@overload
def view(
    row: Assignment,
    audience: Literal["instructor"],
    at: datetime,
    fact: TermI9Entity | None,
    current: IssuedOfferEntity | None = None,
) -> schema.RosterAssignment: ...
@overload
def view(
    row: Assignment,
    audience: Literal["student"],
    at: datetime,
    fact: TermI9Entity | None,
    current: IssuedOfferEntity | None = None,
) -> schema.StudentOffer: ...
@overload
def view(
    row: Assignment,
    audience: schema.StaffAudience,
    at: datetime,
    fact: TermI9Entity | None,
    current: IssuedOfferEntity | None = None,
) -> schema.StaffPlacement: ...
def view(
    row: Assignment,
    audience: schema.Audience,
    at: datetime,
    fact: TermI9Entity | None,
    current: IssuedOfferEntity | None = None,
) -> schema.RosterAssignment | schema.StudentOffer | schema.StaffPlacement:
    status = state(row, at)
    offer = current or current_offer(row)
    snapshot = (offer.updated_terms or offer.terms) if offer else draft_terms(row)
    data = status_fields(row, status, offer)
    stage = fact.stage if fact else NEEDS_REVIEW
    eligible = status in HIRED and not snapshot["credit"]
    cleared = eligible and (
        stage in {SIGNED, *FINISHED_I9} or status == Status.COMPLETED
    )
    pending_stage = stage if status == Status.AWAITING and eligible else None
    if audience == "instructor":
        return {
            **data,
            "cleared_to_start": cleared,
            "i9_stage": pending_stage,
            "student": row.user.full_name(),
            "onyen": row.user.display_onyen(),
            "email": row.user.email,
            "level": snapshot["level"],
        }
    placement = schema.OfferPlacement(
        **data,
        cleared_to_start=cleared,
        terms=snapshot,
        actions=allowed(row, audience, status, stage, snapshot["credit"]),
        receipts=[
            schema.OfferReceipt(
                offer_id=o.id,
                version=o.version,
                decision=o.decision,
                at=o.decided_at,
                terms=o.decision_terms or o.terms,
            )
            for o in ([] if current or audience == "summary" else row.offers)
            if o.decision
        ],
    )
    if audience == "student":
        student = schema.StudentOffer(
            **placement,
            i9_stage=pending_stage,
            offer_updated=bool(offer and offer.updated_terms and not offer.decision),
            server_time=at,
            term_name=row.term.name,
            term_i9_verified=stage in FINISHED_I9 and eligible,
        )
        if fact and pending_stage in {INVITED, SIGNED}:
            student["section2_due_on"] = fact.section2_due_on
            if stage == INVITED:
                student["first_work_on"] = fact.first_work_on
        return student
    staff = schema.StaffPlacement(
        **placement,
        history_available=audience in {"hr", "admin"},
        position_number=row.position_number or "",
        epar=row.epar or "",
        i9="N/A"
        if snapshot["credit"]
        else "Complete"
        if stage in FINISHED_I9
        else row.i9_requirement or "Unassessed",
        hr_started_at=row.hr_started_at,
    )
    if audience in {"hr", "admin"}:
        staff["i9_stage"] = (
            stage
            if not snapshot["credit"] and (status in HIRED or status == Status.ENDED)
            else None
        )
    if audience in {"hr", "summary"}:
        staff.update(notes=row.notes or "", pid=row.user.pid, email=row.user.email)
        if audience == "hr":
            due = (
                (
                    fact.section2_due_on
                    if stage == SIGNED
                    else fact.first_work_on
                    if stage == INVITED
                    else None
                )
                if fact
                else None
            )
            staff.update(
                overdue=bool(eligible and due and due < at.astimezone(EASTERN).date()),
                first_work_on=fact.first_work_on if fact else None,
                section2_due_on=fact.section2_due_on if fact else None,
            )

    return staff


# A verified paid appointment returns to Student Accepted while awaiting final HR
# confirmation. Within the cleared group it is further along than Section 1 alone.
COURSE_GROUP_STATES = {
    "Cleared to Work": (Status.COMPLETED, Status.ACCEPTED, Status.AWAITING),
    "Pending": (
        Status.AWAITING,
        Status.ACCEPTED,
        Status.SENT,
        Status.FINAL,
        Status.COMMIT,
        Status.DRAFT,
    ),
    "Inactive": (Status.ENDED, Status.DECLINED, Status.EXPIRED, Status.WITHDRAWN),
}


def course_assignments[T: (schema.RosterAssignment, schema.StaffPlacement)](
    rows: list[T],
) -> list[T]:
    """Group and order an entire course before pagination or CSV export."""
    groups: dict[str, list[T]] = {label: [] for label in COURSE_GROUP_STATES}
    for row in rows:
        status = Status(row["status"])
        if status in COURSE_GROUP_STATES["Inactive"]:
            label = "Inactive"
        elif row["cleared_to_start"] or status == Status.COMPLETED:
            # A completed credit placement has confirmed enrollment and no paid I-9.
            label = "Cleared to Work"
        else:
            label = "Pending"
        row["assignment_group"] = label
        groups[label].append(row)

    def order(row: T) -> tuple[int, str, int]:
        states = COURSE_GROUP_STATES[row.get("assignment_group", "Pending")]
        name = row["student"] if "student" in row else row["terms"]["student"]
        return states.index(Status(row["status"])), name.casefold(), row["id"]

    return [row for group in groups.values() for row in sorted(group, key=order)]


def next_business_day(day: date) -> date:
    day += timedelta(days=1)
    while day.weekday() >= 5:
        day += timedelta(days=1)
    return day
