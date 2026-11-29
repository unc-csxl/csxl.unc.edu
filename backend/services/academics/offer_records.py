"""Common projections of an assignment for staff, its owner and its course roster."""

from datetime import datetime, timezone, timedelta
from decimal import Decimal
from zoneinfo import ZoneInfo

from fastapi import HTTPException
from sqlalchemy import select

from backend.entities import HiringAssignmentEntity as Assignment
from backend.entities import IssuedOfferEntity, TermI9Entity
from backend.models.academics.hiring.hiring_assignment import (
    HiringAssignmentStatus as Status,
)
from backend.models.roster_role import RosterRole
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
    "Report change",
    "Withdraw request",
}


def now():
    return datetime.now(timezone.utc)


def require(condition, detail, code=409):
    if not condition:
        raise HTTPException(
            code, detail, headers=PERMISSION_DENIED_HEADERS if code == 403 else None
        )


def status_label(value):
    """Render historical event and replay labels using the current vocabulary."""
    return Status.SENT.value if value == "Offer Sent" else value


def current_issued_offers(subject_id):
    return (
        select(Assignment)
        .join(
            IssuedOfferEntity,
            (IssuedOfferEntity.assignment_id == Assignment.id)
            & (IssuedOfferEntity.version == Assignment.offer_version),
        )
        .where(Assignment.user_id == subject_id)
    )


def pending_offer(at):
    return (Assignment.status == Status.SENT) & (IssuedOfferEntity.deadline > at)


def pending_notices(session, user_id):
    """Project only home banner fields, ordered by the first response due."""
    query = (
        current_issued_offers(user_id)
        .with_only_columns(
            Assignment.id,
            IssuedOfferEntity.terms["course"].as_string().label("course"),
            IssuedOfferEntity.deadline,
        )
        .where(pending_offer(now()))
        .order_by(IssuedOfferEntity.deadline, Assignment.id)
    )
    return session.execute(query).mappings().all()


def current_offer(row):
    return row.offers[-1] if row.offers else None


def state(row, at):
    if row.ends_on and row.ends_on <= at.astimezone(EASTERN).date():
        return Status.ENDED
    if row.status == Status.SENT and current_offer(row).deadline <= at:
        return Status.EXPIRED
    return row.status


def level_terms(level):
    return dict(
        level=level.title,
        level_id=level.id,
        compensation=str(Decimal(str(level.salary)).quantize(Decimal(".01"))),
        credit=level.course_credit,
        classification=level.classification.value,
        load=level.load,
    )


def draft_terms(row):
    site = row.course_site
    instructors = {
        member.user.id: member.user
        for section in site.sections
        for member in section.staff
        if member.member_role == RosterRole.INSTRUCTOR
    }
    courses = sorted(
        {f"{s.course.subject_code} {s.course.number}" for s in site.sections}
    )
    return dict(
        student=row.user.full_name(),
        course=" / ".join(courses) or site.title,
        instructors=[
            dict(name=u.full_name(), email=u.email)
            for u in sorted(instructors.values(), key=lambda u: u.id)
        ],
        **level_terms(row.hiring_level),
    )


def terms(row):
    offer = current_offer(row)
    return (offer.updated_terms or offer.terms) if offer else draft_terms(row)


def term_i9(session, row):
    return session.get(TermI9Entity, row.i9_record_id) if row.i9_record_id else None


def allowed(row, audience, status, stage, credit):
    if audience == "student":
        return ["Accept", "Decline"] if status == Status.SENT else []
    if audience == "admin":
        if status == Status.DRAFT:
            return ["Edit Draft", "Send", "Delete Draft"]
        if status == Status.SENT:
            return ["Change Hiring Level", "Extend", "Withdraw"]
        if status in REOPENABLE:
            return ["Reopen"]
        if status in HIRED:
            if row.ends_on:
                return ["Change Hiring Level"]
            choices = ["Change Hiring Level", "Report resignation"]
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


def status_fields(row, status, offered=None):
    offered = offered or current_offer(row)
    deadline = (
        offered.deadline
        if offered and status in {Status.SENT, Status.EXPIRED}
        else None
    )
    return dict(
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


def views(session, rows, audience, at):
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
    return [view(row, audience, at, facts.get(row.i9_record_id)) for row in rows]


def view(row, audience, at, fact, current=None):
    status = state(row, at)
    offer = current or current_offer(row)
    snapshot = (offer.updated_terms or offer.terms) if offer else draft_terms(row)
    data = status_fields(row, status, offer)
    stage = fact.stage if fact else NEEDS_REVIEW
    eligible = status in HIRED and not snapshot["credit"]
    data["cleared_to_start"] = eligible and (
        stage in {SIGNED, *FINISHED_I9} or status == Status.COMPLETED
    )
    if audience in {"student", "instructor"}:
        data["i9_stage"] = stage if status == Status.AWAITING and eligible else None
    if audience == "instructor":
        return {
            **data,
            "student": row.user.full_name(),
            "onyen": row.user.display_onyen(),
            "email": row.user.email,
            "level": snapshot["level"],
        }
    data.update(
        terms=snapshot,
        actions=allowed(row, audience, status, stage, snapshot["credit"]),
        receipts=[
            dict(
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
        if data["i9_stage"] in {INVITED, SIGNED}:
            data["section2_due_on"] = fact.section2_due_on
            if stage == INVITED:
                data["first_work_on"] = fact.first_work_on
        data["offer_updated"] = bool(
            offer and offer.updated_terms and not offer.decision
        )
        data["server_time"] = at
        data["term_name"] = row.term.name
        data["term_i9_verified"] = stage in FINISHED_I9 and eligible
    if audience != "student":
        data["history_available"] = audience in {"hr", "admin"}
        data.update(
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
        data["i9_stage"] = (
            stage
            if not snapshot["credit"] and (status in HIRED or status == Status.ENDED)
            else None
        )
    if audience in {"hr", "summary"}:
        data.update(notes=row.notes or "", pid=row.user.pid, email=row.user.email)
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
            data.update(
                overdue=bool(eligible and due and due < at.astimezone(EASTERN).date()),
                first_work_on=fact.first_work_on if fact else None,
                section2_due_on=fact.section2_due_on if fact else None,
            )

    return data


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


def course_assignments(rows: list[dict]) -> list[dict]:
    """Group and order an entire course before pagination or CSV export."""
    groups = {label: [] for label in COURSE_GROUP_STATES}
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

    def order(row):
        states = COURSE_GROUP_STATES[row["assignment_group"]]
        name = row["student"] if "student" in row else row["terms"]["student"]
        return states.index(Status(row["status"])), name.casefold(), row["id"]

    return [row for group in groups.values() for row in sorted(group, key=order)]


def next_business_day(day):
    day += timedelta(days=1)
    while day.weekday() >= 5:
        day += timedelta(days=1)
    return day
