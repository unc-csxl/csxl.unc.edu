"""Filter paid appointments in PostgreSQL before loading the visible page."""

import json

from fastapi import HTTPException
from sqlalchemy import Select, String, case, cast, false, func, or_, select
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import contains_eager

from backend.entities import (
    HRChangeEntity as Change,
    HiringAssignmentEntity as Job,
    IssuedOfferEntity as Offer,
    TermI9Entity as I9,
    UserEntity as User,
)
from backend.models.user import User as Actor
from backend.models.academics.hiring import offer_responses as schema
from .offer_workflow import OfferWorkflow
from . import offer_records as records


def work_counts(flow: OfferWorkflow, actor: Actor, term: str) -> schema.HRWorkCounts:
    """Count active paid appointments awaiting hire and unfinished payroll cases in the term."""
    flow.enforce(actor, "hiring.onboarding")
    flow.require_offer_term(term)
    today = records.now().astimezone(records.EASTERN).date()
    terms = func.coalesce(Offer.updated_terms, Offer.terms, type_=Offer.terms.type)
    appointments = (
        select(func.count(Job.id))
        .join(
            Offer,
            (Offer.assignment_id == Job.id) & (Offer.version == Job.offer_version),
        )
        .where(
            Job.term_id == term,
            Job.status.in_((records.Status.ACCEPTED, records.Status.AWAITING)),
            or_(Job.ends_on.is_(None), Job.ends_on > today),
            ~terms["credit"].as_boolean(),
        )
    )
    changes = (
        select(func.count(Change.id))
        .join(Job, Job.id == Change.assignment_id)
        .where(Job.term_id == term, Change.status != "Resolved")
    )
    pending, unresolved = flow.db.execute(
        select(appointments.scalar_subquery(), changes.scalar_subquery())
    ).one()
    return schema.HRWorkCounts(appointments=pending, payroll_changes=unresolved)


def appointment_page(
    flow: OfferWorkflow,
    actor: Actor,
    term: str,
    filters: schema.AppointmentQuery,
    page: int | None = None,
    size: int | None = None,
) -> schema.AppointmentPage:
    hr = flow.permissions.check(actor, "hiring.onboarding", "*")
    if not hr:
        flow.enforce(actor, "hiring.summary")
    at = records.now()
    today = at.astimezone(records.EASTERN).date()
    terms = func.coalesce(Offer.updated_terms, Offer.terms, type_=Offer.terms.type)
    course, level = (terms[key].as_string() for key in ("course", "level"))
    credit = terms["credit"].as_boolean()
    ended = Job.ends_on <= today
    stage = func.coalesce(I9.stage, records.NEEDS_REVIEW)
    base = (
        select(Job, Offer)
        .join(
            Offer,
            (Offer.assignment_id == Job.id) & (Offer.version == Job.offer_version),
        )
        .join(Job.user)
        .outerjoin(I9, Job.i9_record_id == I9.id)
        .where(Job.term_id == term, Job.status.in_(records.HIRED))
    )
    scope = filters.get("scope", "all")
    if scope in {"paid", "credit"}:
        base = base.where(credit == (scope == "credit"))
    query = base
    status = filters.get("status")
    if status == "Ended":
        query = query.where(ended)
    elif status:
        query = query.where(or_(Job.ends_on.is_(None), ~ended))
        if status != "active":
            state = next((s for s in records.HIRED if s.value == status), None)
            query = query.where(Job.status == state if state else false())
    if text := filters.get("filter", "").strip():
        searchable = func.concat_ws(
            " ",
            User.first_name,
            User.last_name,
            cast(User.pid, String),
            User.onyen,
            course,
            level,
            Job.position_number,
            Job.epar,
        )
        query = query.where(
            func.lower(searchable).contains(text.lower(), autoescape=True)
        )
    if value := filters.get("course"):
        query = query.where(
            func.array_position(func.string_to_array(course, " / "), value).is_not(None)
        )
    if value := filters.get("instructor"):
        query = query.where(
            cast(terms["instructors"], JSONB).contains([{"email": value}])
        )
    if value := filters.get("stage"):
        records.require(hr, "HR onboarding access is required for I-9 milestones.", 403)
        query = query.where(~credit, stage == value)
    if filters.get("missing"):
        query = query.where(
            ~credit,
            or_(
                func.coalesce(Job.position_number, "") == "",
                func.coalesce(Job.epar, "") == "",
            ),
        )

    def count(statement: Select[tuple[Job, Offer]]) -> int:
        return (
            flow.db.scalar(
                statement.with_only_columns(
                    func.count(Job.id), maintain_column_froms=True
                )
            )
            or 0
        )

    total = count(base)
    length = count(query)
    due = case(
        (stage == records.SIGNED, I9.section2_due_on),
        (stage == records.INVITED, I9.first_work_on),
    )
    query = query.options(
        contains_eager(Job.user), contains_eager(Job.i9_record)
    ).order_by(
        case(
            (ended, 3),
            (Job.status == records.Status.COMPLETED, 2),
            (due < today, 0),
            else_=1,
        ),
        due.asc().nulls_last(),
        User.last_name,
        User.first_name,
        Job.id,
    )
    if page is not None:
        if size is None or page < 0 or not 0 < size <= 100:
            raise HTTPException(422, "Choose a page size from 1 to 100.")
        query = query.limit(size).offset(page * size)
    pairs = flow.db.execute(query).all()
    jobs = [job for job, _ in pairs]
    items = [
        records.view(job, "hr" if hr else "summary", at, job.i9_record, current=offer)
        for job, offer in pairs
    ]
    if hr and jobs:
        peers = (
            base.with_only_columns(
                Job.user_id,
                Job.i9_record_id,
                func.count(Job.id),
                maintain_column_froms=True,
            )
            .where(
                ~credit,
                Job.user_id.in_({j.user_id for j in jobs}),
                or_(Job.ends_on.is_(None), ~ended),
            )
            .group_by(Job.user_id, Job.i9_record_id)
        )
        counts = {(user, record): n for user, record, n in flow.db.execute(peers)}
        for job, item in zip(jobs, items):
            item["covered_count"] = counts.get((job.user_id, job.i9_record_id), 0)
    return schema.AppointmentPage(
        items=items,
        length=length,
        total=total,
        can_manage_hr=hr,
        params=schema.AppointmentPageParams(page=page, page_size=size),
    )


def filter_options(
    flow: OfferWorkflow, actor: Actor, term: str
) -> schema.AppointmentFilterOptions:
    if not flow.permissions.check(actor, "hiring.onboarding", "*"):
        flow.enforce(actor, "hiring.summary")
    flow.require_offer_term(term)
    terms = func.coalesce(Offer.updated_terms, Offer.terms, type_=Offer.terms.type)
    result = flow.db.execute(
        select(terms["course"].as_string(), cast(terms["instructors"], String))
        .join_from(
            Job,
            Offer,
            (Offer.assignment_id == Job.id) & (Offer.version == Job.offer_version),
        )
        .where(Job.term_id == term, Job.status.in_(records.HIRED))
        .distinct()
    )
    courses: set[str] = set()
    instructors: dict[str, str] = {}
    for course, contacts in result:
        courses.update(course.split(" / "))
        instructors.update(
            {i["email"]: i["name"] for i in json.loads(contacts or "[]")}
        )

    def options(values: dict[str, str]) -> list[schema.FilterOption]:
        return [
            schema.FilterOption(value=key, name=name)
            for key, name in sorted(values.items(), key=lambda v: (v[1], v[0]))
        ]

    return schema.AppointmentFilterOptions(
        courses=sorted(courses), instructors=options(instructors)
    )
