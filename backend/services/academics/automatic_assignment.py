"""Plan coordinator drafts in instructor order using each student's course preferences."""

from collections import defaultdict
from dataclasses import dataclass
from fractions import Fraction
from math import inf

from sqlalchemy import func, select
from sqlalchemy.orm import Session, joinedload, selectinload

from backend.entities import (
    ApplicationReviewEntity as Review,
    HiringAssignmentEntity as Assignment,
)
from backend.entities.academics import SectionEntity, TermEntity
from backend.entities.application_entity import ApplicationEntity
from backend.entities.office_hours import CourseSiteEntity
from backend.entities.section_application_table import section_application_table
from backend.models.academics.hiring.application_review import ApplicationReviewStatus
from backend.models.academics.hiring import offer_responses as schema
from . import offer_records
from .hiring import (
    available_coverage,
    level_coverage,
    review_catalog,
    review_level_choices,
)


@dataclass(frozen=True)
class Candidate:
    draft: schema.AutomaticDraft
    student_priority: tuple[float, int]
    cost: Fraction


def match(
    queues: dict[int, list[Candidate]], budget: dict[int, Fraction]
) -> list[schema.AutomaticDraft]:
    """Hold at most one feasible course per student, improving it when a preferred course has room."""
    held: dict[int, Candidate] = {}
    remaining = budget.copy()
    while True:
        changed = False
        for site, candidates in queues.items():
            for candidate in candidates:
                if remaining[site] <= 0:
                    break
                user = candidate.draft["user_id"]
                previous = held.get(user)
                if previous and previous.student_priority <= candidate.student_priority:
                    continue
                if candidate.cost > remaining[site]:
                    if previous is None:
                        break  # Preserve instructor order even if a later, smaller load would fit.
                    continue
                if previous:
                    remaining[previous.draft["course_site_id"]] += previous.cost
                held[user] = candidate
                remaining[site] -= candidate.cost
                changed = True
        if not changed:
            break
    # Return each course's final selections in the instructor's original order.
    return [
        c.draft
        for candidates in queues.values()
        for c in candidates
        if held.get(c.draft["user_id"]) is c
    ]


def plan(db: Session, term: TermEntity) -> list[schema.AutomaticDraft]:
    """Calculate the proposed drafts from current enrollments, appointments, levels and rankings."""
    sections = (
        select(SectionEntity)
        .join(SectionEntity.course_site)
        .where(CourseSiteEntity.term_id == term.id)
        .options(joinedload(SectionEntity.course))
        .order_by(SectionEntity.id)
    )
    jobs = (
        select(Assignment)
        .where(Assignment.term_id == term.id)
        .options(joinedload(Assignment.hiring_level), selectinload(Assignment.offers))
        .order_by(Assignment.id)
    )
    enrollment: dict[int, int] = defaultdict(int)
    courses: dict[int, set[str]] = defaultdict(set)
    for section in db.scalars(sections):
        if section.course_site_id is not None:
            enrollment[section.course_site_id] += section.enrolled
            courses[section.course_site_id].add(
                f"{section.course.subject_code} {section.course.number}"
            )

    assigned: set[int] = set()
    prior_placements: set[tuple[int, int]] = set()
    active: dict[int, list[Assignment]] = defaultdict(list)
    at = offer_records.now()
    for job in db.scalars(jobs):
        prior_placements.add((job.course_site_id, job.user_id))
        if offer_records.state(job, at) in offer_records.ACTIVE:
            assigned.add(job.user_id)
            active[job.course_site_id].append(job)
    budget = {
        site: available_coverage(count, active[site])
        for site, count in enrollment.items()
    }
    catalog = review_catalog(db, term)
    levels = {level.id: level for level in catalog}
    selections = section_application_table.c
    rank = (
        select(func.min(selections.preference))
        .select_from(section_application_table)
        .join(SectionEntity, SectionEntity.id == selections.section_id)
        .where(
            selections.application_id == Review.application_id,
            SectionEntity.course_site_id == Review.course_site_id,
        )
        .correlate(Review)
        .scalar_subquery()
    )
    reviews = (
        select(Review, rank)
        .join(Review.application)
        .join(Review.course_site)
        .where(
            ApplicationEntity.term_id == term.id,
            CourseSiteEntity.term_id == term.id,
            Review.status == ApplicationReviewStatus.PREFERRED,
        )
        .options(joinedload(Review.application).joinedload(ApplicationEntity.user))
        .order_by(Review.course_site_id, Review.preference, Review.id)
    )
    queues: dict[int, list[Candidate]] = defaultdict(list)
    for review, priority in db.execute(reviews):
        site, app = review.course_site_id, review.application
        if (
            budget.get(site, 0) <= 0
            or app.user_id in assigned
            or (site, app.user_id) in prior_placements
        ):
            continue
        choices, default = review_level_choices(app, catalog)
        level_id = (
            review.desired_level_id if review.desired_level_id is not None else default
        )
        if level_id is None or not any(choice.id == level_id for choice in choices):
            continue
        level = levels[level_id]
        if level.load < 0 or level.salary < 0:
            continue
        queues[site].append(
            Candidate(
                draft=schema.AutomaticDraft(
                    course_site_id=site,
                    course=" / ".join(sorted(courses[site])),
                    user_id=app.user_id,
                    student=app.user.full_name(),
                    application_review_id=review.id,
                    level_id=level.id,
                    level=level.title,
                ),
                student_priority=(priority if priority is not None else inf, site),
                cost=level_coverage(level),
            )
        )
    return match(queues, budget)
