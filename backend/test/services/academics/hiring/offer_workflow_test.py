"""Integration checks for transactions that cannot be exercised reliably by browser timing."""

from collections.abc import Callable
from typing import Literal

from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from threading import Barrier
from uuid import uuid4

import pytest
from alembic.migration import MigrationContext
from alembic.operations import Operations
from fastapi import HTTPException
from pydantic import ValidationError
from sqlalchemy import func, select, text
from sqlalchemy.exc import DBAPIError
from sqlalchemy.orm import Session

from backend.entities import (
    ApplicationReviewEntity,
    HiringAssignmentEntity,
    HiringEventEntity,
    HiringLevelEntity,
    HRChangeEntity,
    IssuedOfferEntity,
    TermI9Entity,
    UserEntity,
)
from backend.entities.academics import SectionEntity, TermEntity
from backend.entities.application_entity import ApplicationEntity
from backend.entities.section_application_table import section_application_table
from backend.models.academics.hiring.application_review import ApplicationReviewStatus
from backend.migrations.versions import (
    a27c20261130_term_offer_settings as term_migration,
    f32720261128_spring_2027_ta_hiring as hiring_migration,
)
from backend.models.academics.hiring.hiring_level import (
    HiringLevelClassification as Level,
)
from backend.models.academics.hiring.offer_workflow import (
    Action,
    CaseAction,
    Command,
    Decision,
    NewDraft,
    ReleaseDrafts,
)
from backend.models.user import User
from backend.models.academics.hiring import offer_responses as schema
from backend.models.academics.hiring.offer_workflow import PendingTAOffer
from backend.services.academics import offer_records
from backend.services.academics.hiring import HiringService
from backend.services.academics.offer_workflow import OfferWorkflow
from backend.services.permission import PermissionService
from backend.test.hiring_stories.seed import actors, enable_offers, terms

START = datetime(2026, 12, 7, 15, tzinfo=timezone.utc)
CUTOFF = datetime(2026, 12, 12, 5, tzinfo=timezone.utc)


@pytest.fixture()
def flow(session: Session, monkeypatch: pytest.MonkeyPatch) -> OfferWorkflow:
    monkeypatch.setattr(offer_records, "now", lambda: START)
    terms(session)
    enable_offers(session, "27S", CUTOFF)
    for hours, pay, credit in [(10, 2000, False), (5, 1000, False), (5, 0, True)]:
        session.add(
            HiringLevelEntity(
                title=f"{hours}h {'credit' if credit else 'paid'}",
                salary=pay,
                load=hours / 10,
                classification=Level.UG,
                is_active=True,
                course_credit=credit,
            )
        )
    actors(session)
    session.commit()
    return OfferWorkflow(session, PermissionService(session))


def user(flow: OfferWorkflow, id: int) -> User:
    return flow.db.get_one(UserEntity, id).to_model()


def create(
    flow: OfferWorkflow,
    site: int = 1,
    student: int = 7,
    level: int = 1,
    term: str = "27S",
) -> int:
    return flow.create(
        user(flow, 1),
        NewDraft(
            command_key=uuid4(),
            term_id=term,
            course_site_id=site,
            user_id=student,
            level_id=level,
        ),
    )["id"]


def command(flow: OfferWorkflow, id: int, action: str, **fields: object) -> Action:
    row = flow.db.get_one(HiringAssignmentEntity, id)
    return Action.model_validate(
        dict(
            action=action,
            command_key=uuid4(),
            offer_id=row.offers[-1].id if row.offers else None,
            revision=row.revision,
            **fields,
        )
    )


def issue(
    flow: OfferWorkflow,
    site: int = 1,
    student: int = 7,
    level: int = 1,
    term: str = "27S",
) -> int:
    id = create(flow, site, student, level, term)
    flow.act(user(flow, 1), id, command(flow, id, "Send", deadline=CUTOFF))
    return id


def answer(
    flow: OfferWorkflow, id: int, decision: Literal["Accept", "Decline"] = "Accept"
) -> schema.DecisionResult:
    row = flow.db.get_one(HiringAssignmentEntity, id)
    return flow.decision(
        user(flow, row.user_id),
        row.offers[-1].id,
        Decision(command_key=uuid4(), revision=row.revision, decision=decision),
    )


def test_automatic_assignment_fills_coverage_in_order_and_resolves_conflicts(
    flow: OfferWorkflow,
) -> None:
    db = flow.db
    lead = user(flow, 1)
    sections: dict[int, SectionEntity] = {}
    for section in db.scalars(
        select(SectionEntity)
        .where(SectionEntity.term_id == "27S")
        .order_by(SectionEntity.id)
    ):
        sections.setdefault(section.course_site_id, section)
        section.enrolled = {1: 15, 2: 15, 3: 12, 4: 30, 6: 30}.get(
            section.course_site_id, 0
        )
    credit = db.get_one(HiringLevelEntity, 3)
    credit.load = 0
    db.commit()
    # Course 1 has two sections and one open appointment, leaving 0.25 coverage.
    open_id = issue(flow, site=1, student=8)
    declined_id = issue(flow, site=4, student=36)
    answer(flow, declined_id, "Decline")

    def applicant(
        student: int,
        choices: list[tuple[int, int, int | None]],
        program: str | None = None,
    ) -> None:
        app = ApplicationEntity(
            user_id=student,
            term_id="27S",
            type="gta" if program else "new_uta",
            program_pursued=program,
        )
        db.add(app)
        db.flush()
        for student_rank, (site, instructor_rank, desired_level) in enumerate(choices):
            db.execute(
                section_application_table.insert().values(
                    application_id=app.id,
                    section_id=sections[site].id,
                    preference=student_rank,
                )
            )
            db.add(
                ApplicationReviewEntity(
                    application=app,
                    course_site_id=site,
                    status=ApplicationReviewStatus.PREFERRED,
                    preference=instructor_rank,
                    desired_level_id=desired_level,
                    notes="",
                )
            )

    applicant(7, [(2, 0, 2), (1, 0, None)])  # Maya prefers the half-load in course 2.
    applicant(32, [(1, 1, None)])  # Pat takes the space Maya freed in course 1.
    applicant(9, [(2, 1, 2)])
    applicant(33, [(3, 0, None)])  # A full UTA cannot fit 0.2 coverage.
    applicant(34, [(3, 1, 2)])  # A half UTA cannot jump that applicant.
    applicant(8, [(4, 0, None)])  # Already reserved in course 1.
    applicant(36, [(4, 1, None)])  # Previously declined this course.
    applicant(31, [(4, 2, 3)])  # Zero paid load, positive course budget.
    applicant(39, [(5, 0, 3)])  # Course 5 has no coverage available.
    half_ms = db.scalars(
        select(HiringLevelEntity).where(HiringLevelEntity.title == "0.5 MS TA")
    ).one()
    applicant(37, [(6, 0, half_ms.id)], "MS")
    applicant(35, [(6, 1, None)], "PHD")
    db.commit()
    preview = flow.preview_automatic_assignment(lead, "27S")
    assert [
        (r["user_id"], r["course_site_id"], r["level_id"]) for r in preview["drafts"]
    ] == [(32, 1, 1), (7, 2, 2), (9, 2, 2), (31, 4, 3), (37, 6, half_ms.id)]
    term_jobs = (
        select(func.count())
        .select_from(HiringAssignmentEntity)
        .where(HiringAssignmentEntity.term_id == "27S")
    )
    assert db.scalar(term_jobs) == 2
    cmd = Command(command_key=uuid4())
    assert flow.apply_automatic_assignment(lead, "27S", cmd) == preview
    assert flow.apply_automatic_assignment(lead, "27S", cmd) == preview
    assert flow.apply_automatic_assignment(
        lead, "27S", Command(command_key=uuid4())
    ) == {"drafts": []}
    assert db.scalar(term_jobs) == 7
    assert db.scalar(select(func.count()).select_from(IssuedOfferEntity)) == 2
    assert (
        db.get_one(HiringAssignmentEntity, open_id).status == offer_records.Status.SENT
    )
    assert (
        db.get_one(HiringAssignmentEntity, declined_id).status
        == offer_records.Status.DECLINED
    )
    rows = db.scalars(
        select(HiringAssignmentEntity).where(
            HiringAssignmentEntity.status == offer_records.Status.DRAFT
        )
    ).all()
    assert {r.application_review_id for r in rows} == {
        d["application_review_id"] for d in preview["drafts"]
    }
    sites = (
        HiringService(db, flow.permissions).get_hiring_admin_overview(lead, "27S").sites
    )
    assert {
        s.course_site_id: s.coverage
        for s in sites
        if s.course_site_id in (1, 2, 3, 4, 6)
    } == {1: 0, 2: 0, 3: 0.2, 4: 0.5, 6: 0}


def test_release_drafts_is_term_scoped_versioned_and_replayable(
    flow: OfferWorkflow,
) -> None:
    lead = user(flow, 1)
    enable_offers(flow.db, "26F", CUTOFF)
    flow.db.commit()
    other_term = create(flow, site=20, term="26F")
    opened = issue(flow)
    accepted = issue(flow, student=8)
    answer(flow, accepted)
    first = create(flow, site=2)
    initial = flow.draft_release_preview(lead, "27S")
    assert initial.count == 1 and initial.default_deadline == CUTOFF
    cmd = ReleaseDrafts(
        command_key=uuid4(), draft_signature=initial.draft_signature, deadline=CUTOFF
    )
    second = create(flow, site=3, level=3)
    with pytest.raises(HTTPException, match="draft assignments changed"):
        flow.release_drafts(lead, "27S", cmd)
    current = flow.draft_release_preview(lead, "27S")
    assert current.count == 2 and current.draft_signature != initial.draft_signature
    cmd = ReleaseDrafts(
        command_key=uuid4(), draft_signature=current.draft_signature, deadline=CUTOFF
    )
    with pytest.raises(HTTPException, match="future response deadline"):
        flow.release_drafts(lead, "27S", cmd.model_copy(update={"deadline": START}))
    assert flow.release_drafts(lead, "27S", cmd).released_count == 2
    assert flow.draft_release_preview(lead, "27S").count == 0
    later = create(flow, site=4)
    assert flow.release_drafts(lead, "27S", cmd).released_count == 2
    for id in (first, second):
        row = flow.db.get_one(HiringAssignmentEntity, id)
        assert row.status.value == "Offer Open" and row.offer_version == 1
        assert row.offers[0].deadline == CUTOFF and row.offers[0].issued_by == lead.id
        assert row.offers[0].terms["credit"] == (id == second)
        event = flow.db.scalars(
            select(HiringEventEntity).where(
                HiringEventEntity.assignment_id == id,
                HiringEventEntity.action == "Send",
            )
        ).one()
        assert (
            event.offer_id == row.offers[0].id
            and event.details["terms"] == row.offers[0].terms
        )
    assert flow.db.get_one(HiringAssignmentEntity, opened).offer_version == 1
    assert (
        flow.db.get_one(HiringAssignmentEntity, accepted).status.value
        == "Student Accepted"
    )
    for id in (other_term, later):
        assert flow.db.get_one(HiringAssignmentEntity, id).status.value == "Draft"


def test_incomplete_draft_prevents_the_entire_term_release(flow: OfferWorkflow) -> None:
    from backend.entities.office_hours import CourseSiteEntity

    lead = user(flow, 1)
    first = create(flow)
    site = CourseSiteEntity(id=90, term_id="27S", title="Course without an instructor")
    flow.db.add(site)
    flow.db.commit()
    second = create(flow, site=site.id, student=8)
    preview = flow.draft_release_preview(lead, "27S")
    with pytest.raises(HTTPException, match="Course without an instructor"):
        flow.release_drafts(
            lead,
            "27S",
            ReleaseDrafts(
                command_key=uuid4(),
                draft_signature=preview.draft_signature,
                deadline=CUTOFF,
            ),
        )
    flow.db.commit()
    for id in (first, second):
        row = flow.db.get_one(HiringAssignmentEntity, id)
        assert row.status.value == "Draft" and not row.offers
    assert (
        flow.db.scalar(
            select(HiringEventEntity.id).where(HiringEventEntity.action == "Send")
        )
        is None
    )


def test_hr_date_defaults_use_last_dated_entry_in_the_term(flow: OfferWorkflow) -> None:
    from backend.services.exceptions import UserPermissionException

    hr, colleague = user(flow, 3), user(flow, 4)
    empty = dict(first_work_on=None, section2_due_on=None)
    assert flow.i9_date_defaults(hr, "27S") == empty
    for reader in (1, 5, 7, 10):
        with pytest.raises(UserPermissionException):
            flow.i9_date_defaults(user(flow, reader), "27S")
    first, second = issue(flow), issue(flow, student=8)
    for job in (first, second):
        answer(flow, job)
    workday = START.date()
    override = workday + timedelta(days=5)
    flow.act(
        hr,
        first,
        command(
            flow, first, "Initiate I-9", first_work_on=workday, section2_due_on=override
        ),
    )
    flow.act(
        colleague,
        second,
        command(flow, second, "Initiate I-9", first_work_on=None, section2_due_on=None),
    )
    assert flow.i9_date_defaults(colleague, "27S") == dict(
        first_work_on=workday.isoformat(), section2_due_on=override.isoformat()
    )
    assert flow.i9_date_defaults(colleague, "26F") == empty
    next_day = workday + timedelta(days=1)
    updated = command(flow, second, "Update I-9 dates", first_work_on=next_day)
    flow.act(colleague, second, updated)
    flow.act(hr, first, command(flow, first, "Record Section 1 signed", confirmed=True))
    assert flow.i9_date_defaults(hr, "27S") == dict(
        first_work_on=next_day.isoformat(), section2_due_on=None
    )
    # Changing only the override retains this student's own workday.
    flow.act(
        hr, first, command(flow, first, "Update I-9 dates", section2_due_on=override)
    )
    flow.act(colleague, second, updated)
    assert flow.i9_date_defaults(hr, "27S") == dict(
        first_work_on=workday.isoformat(), section2_due_on=override.isoformat()
    )
    flow.act(hr, first, command(flow, first, "Update I-9 dates", section2_due_on=None))
    assert flow.i9_date_defaults(hr, "27S") == dict(
        first_work_on=workday.isoformat(), section2_due_on=None
    )
    fact = flow.db.get_one(HiringAssignmentEntity, first).i9_record
    assert fact is not None and fact.section2_due_on == workday + timedelta(days=3)


def test_manual_identity_and_issue_are_atomic_and_idempotent(
    flow: OfferWorkflow,
) -> None:
    manual = dict(
        first_name="Avery",
        last_name="Student",
        pid=711111111,
        email="avery@example.edu",
    )
    new = dict(
        command_key=uuid4(),
        term_id="27S",
        course_site_id=1,
        manual_hire=manual,
        level_id=1,
    )
    for email in (None, "", "not-an-address", "a" * 250 + "@example.edu"):
        with pytest.raises(ValidationError):
            NewDraft.model_validate({**new, "manual_hire": {**manual, "email": email}})
    for override in ({"email": "maya@example.edu"}, {"pid": 710000007}):
        with pytest.raises(HTTPException) as e:
            flow.create(
                user(flow, 1),
                NewDraft.model_validate({**new, "manual_hire": {**manual, **override}}),
            )
        assert e.value.status_code == 409
        flow.db.rollback()
    assert not flow.db.scalar(
        select(UserEntity.id).where(UserEntity.pid == manual.get("pid"))
    )
    cmd = NewDraft.model_validate(new)
    saved = flow.create(user(flow, 1), cmd)
    assert flow.create(user(flow, 1), cmd) == saved
    id = saved["id"]
    send = command(flow, id, "Send", deadline=CUTOFF)
    assert flow.act(user(flow, 1), id, send) == flow.act(user(flow, 1), id, send)
    with pytest.raises(HTTPException):
        flow.act(
            user(flow, 1),
            id,
            send.model_copy(update={"deadline": CUTOFF + timedelta(days=1)}),
        )
    flow.db.rollback()
    assert flow.db.scalar(select(func.count(IssuedOfferEntity.id))) == 1
    received = answer(flow, id)
    assert received["terms"]["compensation"] == "2000.00"
    assert (
        flow.db.scalar(
            select(func.count(HiringEventEntity.id)).where(
                HiringEventEntity.action == "Accept"
            )
        )
        == 1
    )


def test_open_offer_label_on_existing_events_replays_and_filters(
    flow: OfferWorkflow,
) -> None:
    from backend.api.academics.hiring_offers import history, roster_rows

    id = create(flow)
    send = command(flow, id, "Send", deadline=CUTOFF)
    flow.act(user(flow, 1), id, send)
    event = flow.db.scalar(
        select(HiringEventEntity).where(HiringEventEntity.action == "Send")
    )
    assert event is not None and event.result is not None
    event.new_status = "Offer Sent"
    legacy = event.result.copy()
    legacy["status"] = "Offer Sent"
    event.result = legacy
    flow.db.commit()
    assert flow.act(user(flow, 1), id, send).get("status") == "Offer Open"
    assert history(id, user(flow, 1), flow)["events"][-1]["status"] == "Offer Open"
    service = HiringService(flow.db, flow.permissions)
    site = flow.db.get_one(HiringAssignmentEntity, id).course_site
    assert (
        roster_rows(flow, service, user(flow, 5), site, "Offer Sent", "")[0]["status"]
        == "Offer Open"
    )
    stored = event.result
    assert (
        stored is not None and stored.get("status") == event.new_status == "Offer Sent"
    )


def test_no_partial_revision_or_short_extension(flow: OfferWorkflow) -> None:
    id = issue(flow)
    for cmd in [
        command(flow, id, "Extend", deadline=CUTOFF - timedelta(hours=1)),
        command(
            flow,
            id,
            "Change Hiring Level",
            terms={"level_id": 2},
            deadline=START,
        ),
    ]:
        with pytest.raises(HTTPException):
            flow.act(user(flow, 1), id, cmd)
        flow.db.rollback()
    row = flow.db.get_one(HiringAssignmentEntity, id)
    assert (
        row.status.value,
        row.revision,
        row.hiring_level_id,
        len(row.offers),
        row.offers[0].deadline,
    ) == ("Offer Open", 2, 1, 1, CUTOFF)


def race[T](flow: OfferWorkflow, *calls: Callable[[OfferWorkflow], T]) -> list[T | int]:
    engine = flow.db.get_bind()
    flow.db.commit()
    barrier = Barrier(len(calls))

    def run(call: Callable[[OfferWorkflow], T]) -> T | int:
        with Session(engine) as session:
            svc = OfferWorkflow(session, PermissionService(session))
            barrier.wait(timeout=5)
            try:
                return call(svc)
            except HTTPException as e:
                return e.status_code

    with ThreadPoolExecutor(max_workers=len(calls)) as pool:
        results = list(pool.map(run, calls))
    flow.db.expire_all()
    return results


def test_simultaneous_student_answer_and_withdrawal_have_one_winner(
    flow: OfferWorkflow,
) -> None:
    id = issue(flow)
    withdraw = command(flow, id, "Withdraw")
    yes = Decision(command_key=uuid4(), decision="Accept", revision=withdraw.revision)
    offer_id = withdraw.offer_id
    assert offer_id is not None
    results = race(
        flow,
        lambda f: f.act(user(f, 1), id, withdraw),
        lambda f: f.decision(user(f, 7), offer_id, yes),
    )
    assert sum(isinstance(x, dict) for x in results) == 1 and 409 in results
    assert flow.db.get_one(HiringAssignmentEntity, id).revision == 3


def test_extension_racing_worker_at_the_exact_cutoff(
    flow: OfferWorkflow, monkeypatch: pytest.MonkeyPatch
) -> None:
    id = issue(flow)
    extend = command(flow, id, "Extend", deadline=CUTOFF + timedelta(days=1))
    monkeypatch.setattr(offer_records, "now", lambda: CUTOFF)
    result = race(
        flow, lambda f: f.expire_due(), lambda f: f.act(user(f, 1), id, extend)
    )
    assert result[1] == 409
    assert (
        flow.db.scalar(
            select(func.count(HiringEventEntity.id)).where(
                HiringEventEntity.action == "Expire"
            )
        )
        == 1
    )
    assert flow.expire_due() == 0
    row = flow.db.get_one(HiringAssignmentEntity, id)
    assert row.status.value == "Offer Expired" and row.offers[0].decision is None


def test_paid_acceptance_racing_initiation_joins_same_term(flow: OfferWorkflow) -> None:
    source, peer = issue(flow), issue(flow, site=2)
    answer(flow, source)
    start = command(flow, source, "Initiate I-9")
    results = race(
        flow,
        lambda f: f.act(user(f, 3), source, start),
        lambda f: answer(f, peer),
    )
    assert all(isinstance(result, dict) for result in results)
    for id in (source, peer):
        assert (
            flow.db.get_one(HiringAssignmentEntity, id).status
            == offer_records.Status.AWAITING
        )
    assert flow.act(user(flow, 3), source, start) == results[0]
    verify = command(flow, source, "Verify term I-9", confirmed=True)
    also_verify = command(flow, peer, "Verify term I-9", confirmed=True)
    first, second = race(
        flow,
        lambda f: f.act(user(f, 3), source, verify),
        lambda f: f.act(user(f, 4), peer, also_verify),
    )
    assert not isinstance(first, int) and not isinstance(second, int)
    assert "completion_id" in first and "completion_id" in second
    assert first.get("affected_ids") == second.get("affected_ids") == [source, peer]
    assert first["completion_id"] == second["completion_id"]
    assert flow.db.scalar(select(func.count(TermI9Entity.id))) == 1


def test_course_groups_distinguish_verified_acceptances_and_sort_names() -> None:
    # An accepted appointment can be waiting for an invitation or already verified.
    # An awaiting appointment can be on either side of the Section 1 signature.
    rows = [
        schema.RosterAssignment(
            id=i,
            user_id=i,
            course_site_id=1,
            revision=1,
            offer_id=None,
            version=0,
            deadline=None,
            ends_on=None,
            level="UTA",
            onyen=name,
            email="",
            student=name,
            status=status,
            cleared_to_start=cleared,
        )
        for i, (name, status, cleared) in enumerate(
            [
                ("Zoe", "Student Accepted", False),
                ("signed", "Awaiting I-9", True),
                ("confirmed credit", "Hiring Completed", False),
                ("Avery", "Student Accepted", True),
                ("blair", "Student Accepted", False),
                ("invited", "Awaiting I-9", False),
                ("ended", "Ended", False),
                ("draft", "Draft", False),
                ("expired", "Offer Expired", False),
            ]
        )
    ]
    assert [
        (r.get("assignment_group"), r["student"])
        for r in offer_records.course_assignments(rows)
    ] == [
        ("Cleared to Work", "confirmed credit"),
        ("Cleared to Work", "Avery"),
        ("Cleared to Work", "signed"),
        ("Pending", "invited"),
        ("Pending", "blair"),
        ("Pending", "Zoe"),
        ("Pending", "draft"),
        ("Inactive", "ended"),
        ("Inactive", "expired"),
    ]


def test_acceptance_order_against_verification_determines_hiring_approval(
    flow: OfferWorkflow,
) -> None:
    first, late = issue(flow), issue(flow, site=2)
    answer(flow, first)
    flow.act(user(flow, 3), first, command(flow, first, "Initiate I-9"))
    verify = command(flow, first, "Verify term I-9", confirmed=True)
    verified, accepted = race(
        flow,
        lambda f: f.act(user(f, 3), first, verify),
        lambda f: answer(f, late),
    )
    assert not isinstance(accepted, int) and not isinstance(verified, int)
    assert accepted.get("decision") == "Accept"
    row = flow.db.get_one(HiringAssignmentEntity, late)
    assert row.status == offer_records.Status.ACCEPTED
    assert offer_records.views(flow.db, [row], "instructor", START)[0][
        "cleared_to_start"
    ]
    assert (
        flow.act(user(flow, 4), late, command(flow, late, "Complete paid hiring")).get(
            "status"
        )
        == "Hiring Completed"
    )
    fact = offer_records.term_i9(flow.db, row)
    assert fact is not None and fact.id == verified.get("completion_id")


def test_in_progress_i9_scope_and_persistence_after_first_job_ends(
    flow: OfferWorkflow,
) -> None:
    enable_offers(flow.db, "26F", CUTOFF)
    prior = issue(flow, site=20, term="26F")
    source, current, future, ended = [issue(flow, site=i) for i in (1, 2, 3, 4)]
    waived = issue(flow, site=5, student=9)
    credit = issue(flow, site=6, level=3)
    other = issue(flow, student=8)
    declined = issue(flow)
    answer(flow, declined, "Decline")
    for id in (prior, source, current, ended, waived, credit, other):
        answer(flow, id)
    flow.db.get_one(HiringAssignmentEntity, ended).ends_on = START.date()
    flow.act(
        user(flow, 3),
        waived,
        command(flow, waived, "Complete paid hiring", confirmed=True),
    )
    event = flow.act(user(flow, 3), source, command(flow, source, "Initiate I-9"))
    assert event.get("affected_ids") == [source, current]
    status = offer_records.Status
    for id, expected in (
        (prior, status.ACCEPTED),
        (future, status.SENT),
        (credit, status.ACCEPTED),
        (other, status.ACCEPTED),
        (declined, status.DECLINED),
        (ended, status.ENDED),
        (waived, status.COMPLETED),
    ):
        assert (
            offer_records.state(flow.db.get_one(HiringAssignmentEntity, id), START)
            == expected
        )
    for id in (source, current):
        flow.db.get_one(HiringAssignmentEntity, id).ends_on = START.date()
    flow.db.commit()
    receipt = answer(flow, future)
    assert receipt.get("status") == "Awaiting I-9"
    verify = flow.act(
        user(flow, 3), future, command(flow, future, "Verify term I-9", confirmed=True)
    )
    assert verify.get("affected_ids") == [future]
    after = issue(flow, site=7)
    assert answer(flow, after).get("status") == "Student Accepted"
    row = flow.db.get_one(HiringAssignmentEntity, after)
    assert offer_records.views(flow.db, [row], "student", START)[0]["term_i9_verified"]
    assert offer_records.views(flow.db, [row], "hr", START)[0]["i9"] == "Complete"
    assert (
        flow.act(
            user(flow, 3), after, command(flow, after, "Complete paid hiring")
        ).get("status")
        == "Hiring Completed"
    )
    assert (
        flow.db.get_one(IssuedOfferEntity, receipt["offer_id"]).terms
        == receipt["terms"]
    )


def run_migration(session: Session, operation: Callable[[], None]) -> None:
    with Operations.context(MigrationContext.configure(session.connection())):
        operation()


def test_term_migration_round_trips_workflow_and_deadlines(flow: OfferWorkflow) -> None:
    db = flow.db
    run_migration(db, term_migration.downgrade)
    # A second enabled term has its own deadline with a non-UTC offset.
    db.execute(
        text("""INSERT INTO academics__term(id, name, start, "end")
                       VALUES ('28S', 'Spring 2028', '2028-01-05', '2028-05-03')""")
    )
    deadline = datetime.fromisoformat("2027-11-08T17:30:00-05:00")
    db.execute(
        text("""INSERT INTO academics__hiring__cycle(term_id, default_deadline)
                       VALUES ('28S', :deadline)"""),
        {"deadline": deadline},
    )
    run_migration(db, term_migration.upgrade)
    db.expire_all()
    assert db.scalar(text("SELECT to_regclass('academics__hiring__cycle')")) is None
    assert [
        (t.id, t.hiring_offers_enabled, t.hiring_deadline)
        for t in db.scalars(select(TermEntity).order_by(TermEntity.id))
    ] == [("26F", False, None), ("27S", True, CUTOFF), ("28S", True, deadline)]

    # Inserts outside the API receive the new-term default too.
    db.execute(
        text("""INSERT INTO academics__term(id, name, start, "end")
                       VALUES ('28F', 'Fall 2028', '2028-08-15', '2028-12-05')""")
    )
    future = db.get_one(TermEntity, "28F")
    assert future.hiring_offers_enabled and future.hiring_deadline is None
    with (
        pytest.raises(DBAPIError, match="Set a default offer deadline"),
        db.begin_nested(),
    ):
        run_migration(db, term_migration.downgrade)
    assert db.scalar(text("SELECT to_regclass('academics__hiring__cycle')")) is None
    future.hiring_deadline = CUTOFF
    db.flush()
    run_migration(db, term_migration.downgrade)
    assert db.execute(
        text("""SELECT term_id, default_deadline FROM academics__hiring__cycle
                              ORDER BY term_id""")
    ).all() == [
        ("27S", CUTOFF),
        ("28F", CUTOFF),
        ("28S", deadline),
    ]
    run_migration(db, term_migration.upgrade)


def test_migration_preserves_historical_rates_assignments_and_reviews(
    flow: OfferWorkflow,
) -> None:
    db = flow.db
    # These two undergraduate loads have no replacement on their pay/credit track.
    db.add_all(
        [
            HiringLevelEntity(
                title="Other paid",
                salary=3000,
                load=1.5,
                classification=Level.UG,
                is_active=True,
            ),
            HiringLevelEntity(
                title="Other credit",
                salary=0,
                load=1,
                classification=Level.UG,
                is_active=False,
            ),
        ]
    )
    db.commit()
    run_migration(db, term_migration.downgrade)
    run_migration(db, hiring_migration.downgrade)
    assert (
        db.scalar(text("SELECT enum_range(NULL::hiringassignmentstatus)::text"))
        == "{DRAFT,COMMIT,FINAL}"
    )
    assert db.scalar(text("SELECT to_regclass('academics__hiring__offer')")) is None
    run_migration(db, hiring_migration.upgrade)
    db.expire_all()

    levels = {row.title: row for row in db.scalars(select(HiringLevelEntity))}
    assert {
        row.title: (row.salary, row.load, row.course_credit)
        for row in levels.values()
        if row.catalog == "offers"
    } == {
        "10h UTA": (2000, 1, False),
        "5h UTA": (1000, 0.5, False),
        "5h UTA via COMP 227": (0, 0.5, True),
    }
    assert {row.title for row in levels.values() if row.catalog == "legacy"} == {
        "10h paid",
        "5h paid",
        "5h credit",
    }
    assert levels["Other paid"].catalog == levels["Other credit"].catalog == "all"
    assert not levels["Other credit"].is_active
    assert (
        db.scalar(
            text(
                "SELECT default_deadline FROM academics__hiring__cycle WHERE term_id = '27S'"
            )
        )
        == CUTOFF
    )
    prior = db.scalars(select(HiringAssignmentEntity)).one()
    assert (
        prior.term_id,
        prior.hiring_level.catalog,
        prior.status.value,
        prior.i9,
        prior.position_number,
        prior.epar,
    ) == ("26F", "all", "Final", True, "Historic", "Filed")
    review = db.scalars(select(ApplicationReviewEntity)).one()
    assert review.preference == 0 and review.desired_level_id is None


def test_migration_refuses_a_prelaunch_spring_placement(flow: OfferWorkflow) -> None:
    db = flow.db
    run_migration(db, term_migration.downgrade)
    run_migration(db, hiring_migration.downgrade)
    db.execute(
        text("""
        INSERT INTO academics__hiring__assignment
            (term_id, course_site_id, user_id, hiring_level_id, status, created, modified)
        SELECT '27S', 1, user_id, hiring_level_id, 'DRAFT', created, modified
        FROM academics__hiring__assignment WHERE term_id = '26F'
    """)
    )
    with (
        pytest.raises(DBAPIError, match="Review prelaunch Spring 2027 assignments"),
        db.begin_nested(),
    ):
        run_migration(db, hiring_migration.upgrade)
    assert (
        db.scalar(
            text(
                "SELECT count(*) FROM academics__hiring__assignment WHERE term_id = '27S'"
            )
        )
        == 1
    )
    assert db.scalar(text("SELECT to_regclass('academics__hiring__offer')")) is None


def test_migration_can_precede_the_spring_term(session: Session) -> None:
    run_migration(session, term_migration.downgrade)
    run_migration(session, hiring_migration.downgrade)
    run_migration(session, hiring_migration.upgrade)
    assert session.scalar(text("SELECT count(*) FROM academics__hiring__cycle")) == 0
    assert session.scalar(select(func.count(HiringLevelEntity.id))) == 3


def test_existing_conditional_case_can_still_be_released_and_replaced(
    flow: OfferWorkflow,
) -> None:
    id = issue(flow)
    receipt = answer(flow, id)
    event = HiringEventEntity(
        assignment_id=id,
        offer_id=receipt["offer_id"],
        actor_id=1,
        action="Report change",
        recorded_at=START,
        prior_status="Student Accepted",
        new_status="Student Accepted",
        request={},
        details={"before_terms": receipt["terms"]},
    )
    flow.db.add(event)
    flow.db.flush()
    case = HRChangeEntity(
        assignment_id=id,
        triggering_event_id=event.id,
        kind="Terms change",
        instruction="Review only",
        status="Open",
        revision=1,
        reported_on=START.date(),
        claim_due_on=START.date(),
        evidence="Previously filed request",
        proposed_terms={"level_id": 2},
    )
    flow.db.add(case)
    flow.db.commit()
    case_id = case.id
    flow.act(
        user(flow, 1),
        id,
        command(
            flow,
            id,
            "Authorize end",
            case_id=case_id,
            case_revision=1,
            confirmed=True,
            effective_on=START.date(),
            evidence="Signed student release.",
        ),
    )
    replacement = flow.create(
        user(flow, 1),
        NewDraft(
            command_key=uuid4(),
            term_id="27S",
            course_site_id=1,
            user_id=7,
            level_id=2,
            replacement_case_id=case_id,
        ),
    )["id"]
    flow.act(
        user(flow, 1), replacement, command(flow, replacement, "Send", deadline=CUTOFF)
    )
    answer(flow, replacement, "Decline")
    assert (
        offer_records.state(flow.db.get_one(HiringAssignmentEntity, id), START).value
        == "Ended"
    )
    assert (
        flow.db.get_one(IssuedOfferEntity, receipt["offer_id"]).terms
        == receipt["terms"]
    )
    assert flow.db.get_one(HRChangeEntity, case_id).replacement_id == replacement


def test_open_level_edit_keeps_deadline_and_signs_only_terms_seen(
    flow: OfferWorkflow,
) -> None:
    id = issue(flow)
    cmd = command(flow, id, "Change Hiring Level", terms={"level_id": 2})
    decision = Decision(command_key=uuid4(), decision="Accept", revision=cmd.revision)
    saved = flow.act(user(flow, 1), id, cmd)
    assert flow.act(user(flow, 1), id, cmd) == saved
    assert cmd.offer_id is not None
    with pytest.raises(HTTPException) as stale:
        flow.decision(user(flow, 7), cmd.offer_id, decision)
    assert stale.value.status_code == 409
    flow.db.rollback()
    row = flow.db.get_one(HiringAssignmentEntity, id)
    offer = row.offers[0]
    assert (
        row.offer_version,
        offer.id,
        offer.deadline,
        offer.initial_deadline,
        offer.decided_at,
    ) == (1, cmd.offer_id, CUTOFF, CUTOFF, None)
    assert offer.terms["level_id"] == 1
    assert offer.updated_terms is not None
    assert offer.updated_terms["level_id"] == row.hiring_level_id == 2
    receipt = answer(flow, id)
    assert receipt["terms"]["compensation"] == "1000.00"
    assert offer.decision_terms == offer.updated_terms == receipt["terms"]
    assert not flow.db.scalar(select(HRChangeEntity.id))


def test_downgrade_refuses_to_discard_decisions_and_open_offers(
    flow: OfferWorkflow,
) -> None:
    accepted = issue(flow)
    signed = answer(flow, accepted)
    declined = issue(flow, site=2)
    refused = answer(flow, declined, "Decline")
    pending = issue(flow, site=3)
    with (
        pytest.raises(DBAPIError, match="Archive hiring workflow records"),
        flow.db.begin_nested(),
    ):
        run_migration(flow.db, term_migration.downgrade)
        run_migration(flow.db, hiring_migration.downgrade)
    flow.db.expire_all()
    for receipt in (signed, refused):
        offer = flow.db.get_one(IssuedOfferEntity, receipt["offer_id"])
        assert offer.decision_terms == offer.terms == receipt["terms"]
        assert offer.decided_at is not None and isinstance(receipt["at"], str)
        assert (
            offer.decided_at.isoformat()
            == datetime.fromisoformat(receipt["at"]).isoformat()
        )
    assert (
        flow.db.get_one(HiringAssignmentEntity, pending).offers[0].decision_terms
        is None
    )


def test_open_level_edit_racing_acceptance_has_one_winner(flow: OfferWorkflow) -> None:
    id = issue(flow)
    change = command(flow, id, "Change Hiring Level", terms={"level_id": 2})
    accept = Decision(command_key=uuid4(), decision="Accept", revision=change.revision)
    offer_id = change.offer_id
    assert offer_id is not None
    results = race(
        flow,
        lambda f: f.act(user(f, 1), id, change),
        lambda f: f.decision(user(f, 7), offer_id, accept),
    )
    assert sum(isinstance(x, dict) for x in results) == 1 and 409 in results
    assert not flow.db.scalar(select(HRChangeEntity.id))
    offer = flow.db.get_one(IssuedOfferEntity, change.offer_id)
    if offer.decision:
        assert offer.decision_terms is not None
        assert offer.decision_terms["level_id"] == 1
    else:
        assert offer.updated_terms is not None
        assert offer.updated_terms["level_id"] == 2


@pytest.mark.parametrize("hr_action", [None, "Initiate I-9", "Complete paid hiring"])
def test_paid_level_change_preserves_decision_and_onboarding(
    flow: OfferWorkflow, hr_action: str | None
) -> None:
    from backend.api.academics.hiring_offers import change_action, mine

    id = issue(flow)
    receipt = answer(flow, id)
    if hr_action:
        flow.act(user(flow, 3), id, command(flow, id, hr_action, confirmed=True))
    row = flow.db.get_one(HiringAssignmentEntity, id)
    before = row.status, row.i9_requirement, row.hr_started_at, row.ends_on
    cmd = command(flow, id, "Change Hiring Level", terms={"level_id": 2})
    result = flow.act(user(flow, 1), id, cmd)
    assert result == flow.act(user(flow, 1), id, cmd)
    assert flow.db.scalar(select(func.count(HRChangeEntity.id))) == 1
    case = flow.payroll.list("27S", START)[0]
    assert (case["before_terms"]["level_id"], case["proposed_terms"]["level_id"]) == (
        1,
        2,
    )
    assert case["changed_by"] == "Cece Coordinator"
    assert case["effective_on"] == "2027-01-06"
    assert case["case_status"] == "Open"
    paid = CaseAction(
        action="Mark as Processed", revision=case["case_revision"], command_key=uuid4()
    )
    with pytest.raises(HTTPException) as unclaimed:
        change_action(case["id"], paid, user(flow, 3), flow)
    assert unclaimed.value.status_code == 403
    flow.db.rollback()
    claim = CaseAction(
        action="Claim", revision=case["case_revision"], command_key=uuid4()
    )
    claimed = change_action(case["id"], claim, user(flow, 3), flow)
    assert change_action(case["id"], claim, user(flow, 3), flow) == claimed
    with pytest.raises(HTTPException) as other_owner:
        change_action(case["id"], paid, user(flow, 4), flow)
    assert other_owner.value.status_code == 403
    flow.db.rollback()
    processed = change_action(case["id"], paid, user(flow, 3), flow)
    assert change_action(case["id"], paid, user(flow, 3), flow) == processed
    case = flow.payroll.list("27S", START)[0]
    assert (case["case_status"], case["owner"], case.get("resolved_at")) == (
        "Resolved",
        "Tatyana Payroll",
        START,
    )
    assert (row.status, row.i9_requirement, row.hr_started_at, row.ends_on) == before
    (student,) = mine("27S", False, user(flow, 7), flow)
    assert (
        student["id"],
        student["offer_id"],
        student["version"],
        student["terms"]["level_id"],
    ) == (id, cmd.offer_id, 1, 2)
    assert student["actions"] == []
    (signed,) = student["receipts"]
    assert signed["terms"] == receipt["terms"]
    assert signed["at"] == row.offers[0].decided_at
    assert answer(flow, id)["terms"] == receipt["terms"]


def test_multiple_level_changes_must_be_processed_in_order(
    flow: OfferWorkflow, monkeypatch: pytest.MonkeyPatch
) -> None:
    from backend.api.academics.hiring_offers import change_action

    id = issue(flow)
    answer(flow, id)
    first = flow.act(
        user(flow, 1),
        id,
        command(flow, id, "Change Hiring Level", terms={"level_id": 2}),
    )
    later = datetime(2027, 2, 4, 4, tzinfo=timezone.utc)
    monkeypatch.setattr(offer_records, "now", lambda: later)
    second = flow.act(
        user(flow, 1),
        id,
        command(flow, id, "Change Hiring Level", terms={"level_id": 1}),
    )
    assert "case_id" in first and "case_id" in second
    for case_id, owner_id in ((first["case_id"], 3), (second["case_id"], 4)):
        change_action(
            case_id,
            CaseAction(command_key=uuid4(), action="Claim", revision=1),
            user(flow, owner_id),
            flow,
        )
    process = CaseAction(command_key=uuid4(), action="Mark as Processed", revision=1)
    with pytest.raises(HTTPException) as out_of_order:
        change_action(second["case_id"], process, user(flow, 4), flow)
    assert out_of_order.value.status_code == 409
    flow.db.rollback()
    change_action(
        first["case_id"],
        process.model_copy(update={"command_key": uuid4()}),
        user(flow, 3),
        flow,
    )
    change_action(second["case_id"], process, user(flow, 4), flow)
    first_case, second_case = flow.payroll.list("27S", later)
    assert (
        first_case["proposed_terms"]["level_id"]
        == second_case["before_terms"]["level_id"]
        == 2
    )
    assert second_case["effective_on"] == "2027-02-03"
    assert second_case["owner"] == "Ashleigh Payroll"


def test_acceptance_starts_onboarding_for_the_current_open_offer_terms(
    flow: OfferWorkflow,
) -> None:
    other = issue(flow)
    answer(flow, other)
    flow.act(user(flow, 3), other, command(flow, other, "Initiate I-9"))
    for site, original, new, status in [
        (2, 1, 3, "Student Accepted"),
        (3, 3, 2, "Awaiting I-9"),
    ]:
        id = issue(flow, site=site, level=original)
        flow.act(
            user(flow, 1),
            id,
            command(flow, id, "Change Hiring Level", terms={"level_id": new}),
        )
        receipt = answer(flow, id)
        assert (receipt.get("status"), receipt["terms"]["level_id"]) == (status, new)
    assert not flow.db.scalar(select(HRChangeEntity.id))


@pytest.mark.parametrize(
    ("level", "hr_action", "needs_payroll"),
    [
        (1, None, False),
        (1, "Record HR start", True),
        (1, "Initiate I-9", True),
        (1, "Complete paid hiring", True),
        (3, "Finalize credit", False),
    ],
)
def test_course_reassignment_preserves_accepted_terms_and_hiring_progress(
    flow: OfferWorkflow, level: int, hr_action: str | None, needs_payroll: bool
) -> None:
    row_id = issue(flow, level=level)
    receipt = answer(flow, row_id)
    if hr_action:
        actor = user(flow, 1 if hr_action == "Finalize credit" else 3)
        flow.act(
            actor,
            row_id,
            command(
                flow,
                row_id,
                hr_action,
                occurred_at=START,
                confirmed=True,
                evidence="Confirmed",
            ),
        )
    row = flow.db.get_one(HiringAssignmentEntity, row_id)
    prior = (
        row.status,
        row.hr_started_at,
        row.i9_record_id,
        row.hiring_level_id,
        row.ends_on,
    )
    move = command(flow, row_id, "Reassign Course", course_site_id=2)
    result = flow.act(user(flow, 1), row_id, move)
    assert flow.act(user(flow, 1), row_id, move) == result
    assert ("case_id" in result) == needs_payroll
    cases = flow.payroll.list("27S", START)
    assert len(cases) == int(needs_payroll)
    if cases:
        assert (cases[0]["kind"], cases[0]["case_status"], cases[0]["owner_id"]) == (
            "Course reassignment",
            "Open",
            None,
        )
        assert (
            cases[0]["before_terms"]["course"],
            cases[0]["proposed_terms"]["course"],
        ) == ("COMP 211", "COMP 210")
    assert row.course_site_id == 2
    assert (
        row.status,
        row.hr_started_at,
        row.i9_record_id,
        row.hiring_level_id,
        row.ends_on,
    ) == prior
    assert len(row.offers) == 1
    assert (
        answer(flow, row_id)["terms"]
        == row.offers[0].decision_terms
        == receipt["terms"]
    )


def test_hr_work_counts_only_active_paid_hires_and_unresolved_cases(
    flow: OfferWorkflow, monkeypatch: pytest.MonkeyPatch
) -> None:
    from backend.services.academics.hr_appointments import work_counts

    lead, hr = user(flow, 1), user(flow, 3)
    create(flow)
    issue(flow)
    answer(flow, issue(flow, level=3))
    declined = issue(flow, student=8)
    answer(flow, declined, "Decline")
    assert work_counts(flow, hr, "27S") == {"appointments": 0, "payroll_changes": 0}
    paid = issue(flow)
    answer(flow, paid)
    ongoing = issue(flow, site=2)
    answer(flow, ongoing)
    flow.act(hr, paid, command(flow, paid, "Confirm existing I-9", confirmed=True))
    flow.act(hr, paid, command(flow, paid, "Complete paid hiring"))
    assert work_counts(flow, hr, "27S") == {"appointments": 1, "payroll_changes": 0}
    today = START.astimezone(offer_records.EASTERN).date()
    flow.act(
        lead,
        ongoing,
        command(
            flow,
            ongoing,
            "Report resignation",
            reported_on=today,
            last_working_on=today,
            evidence="Written notice",
        ),
    )
    assert work_counts(flow, hr, "27S") == {"appointments": 1, "payroll_changes": 1}
    monkeypatch.setattr(offer_records, "now", lambda: START + timedelta(days=1))
    assert work_counts(flow, hr, "27S") == {"appointments": 0, "payroll_changes": 1}


def test_reassignment_counts_hr_work_on_the_specific_appointment(
    flow: OfferWorkflow,
) -> None:
    from backend.api.academics.hiring_offers import change_action

    lead, hr = user(flow, 1), user(flow, 3)
    first, peer = issue(flow), issue(flow, site=2)
    answer(flow, first)
    answer(flow, peer)
    flow.act(hr, first, command(flow, first, "Initiate I-9"))
    # The invitation was recorded by HR against both accepted appointments.
    assert "case_id" in flow.act(
        lead, peer, command(flow, peer, "Reassign Course", course_site_id=3)
    )
    later = issue(flow, site=4)
    answer(flow, later)
    # This student's later acceptance automatically joins the existing term I-9.
    assert "case_id" not in flow.act(
        lead, later, command(flow, later, "Reassign Course", course_site_id=5)
    )
    level = flow.act(
        lead, later, command(flow, later, "Change Hiring Level", terms={"level_id": 2})
    )
    assert "case_id" in level
    assert "case_id" not in flow.act(
        lead, later, command(flow, later, "Reassign Course", course_site_id=6)
    )
    change_action(
        level["case_id"],
        CaseAction(action="Claim", revision=1, command_key=uuid4()),
        hr,
        flow,
    )
    assert "case_id" in flow.act(
        lead, later, command(flow, later, "Reassign Course", course_site_id=7)
    )


def test_level_changes_stay_in_the_awarded_track_and_active_catalog(
    flow: OfferWorkflow,
) -> None:
    id = issue(flow)
    answer(flow, id)
    for bad_level in (1, 3):  # same level and paid-to-credit switch
        with pytest.raises(HTTPException) as error:
            flow.act(
                user(flow, 1),
                id,
                command(flow, id, "Change Hiring Level", terms={"level_id": bad_level}),
            )
        assert error.value.status_code == 422
        flow.db.rollback()
    level = flow.db.get_one(HiringLevelEntity, 2)
    level.is_active = False
    flow.db.commit()
    with pytest.raises(HTTPException):
        flow.act(
            user(flow, 1),
            id,
            command(flow, id, "Change Hiring Level", terms={"level_id": 2}),
        )
    flow.db.rollback()
    credit = issue(flow, site=2, level=3)
    receipt = answer(flow, credit)
    extra = HiringLevelEntity(
        title="10h credit",
        salary=0,
        load=1.0,
        classification=Level.UG,
        is_active=True,
        course_credit=True,
    )
    flow.db.add(extra)
    flow.db.commit()
    flow.act(
        user(flow, 1),
        credit,
        command(flow, credit, "Change Hiring Level", terms={"level_id": extra.id}),
    )
    assert not flow.db.scalar(select(HRChangeEntity.id))
    row = flow.db.get_one(HiringAssignmentEntity, credit)
    assert (
        offer_records.terms(row)["level"] == "10h credit"
        and row.offers[0].decision_terms == receipt["terms"]
    )


def test_budget_fixture_and_active_course_checkmarks(
    flow: OfferWorkflow, monkeypatch: pytest.MonkeyPatch
) -> None:
    # Cece's nine-row fixture spans all eight business states and the credit track.
    create(flow)
    sent = issue(flow, student=8)
    accepted = issue(flow, student=9, level=2)
    answer(flow, accepted)
    credit = issue(flow, student=6, level=3)
    answer(flow, credit)
    declined = issue(flow)
    answer(flow, declined, "Decline")
    expired = issue(flow)
    awaiting = issue(flow, student=10, level=2)
    answer(flow, awaiting)
    flow.act(user(flow, 3), awaiting, command(flow, awaiting, "Initiate I-9"))
    completed = issue(flow, student=5)
    answer(flow, completed)
    flow.act(
        user(flow, 4),
        completed,
        command(flow, completed, "Complete paid hiring", confirmed=True),
    )
    withdrawn = issue(flow)
    flow.act(user(flow, 1), withdrawn, command(flow, withdrawn, "Withdraw"))
    flow.act(
        user(flow, 1),
        sent,
        command(flow, sent, "Extend", deadline=CUTOFF + timedelta(days=1)),
    )
    monkeypatch.setattr(offer_records, "now", lambda: CUTOFF)
    assert flow.expire_due() == 1
    service = HiringService(flow.db, flow.permissions)

    def totals() -> tuple[float, list[int]]:
        site = next(
            s
            for s in service.get_hiring_admin_overview(user(flow, 1), "27S").sites
            if s.course_site_id == 1
        )
        detail = service.get_hiring_admin_course_overview(user(flow, 1), 1)
        assert detail.total_cost == site.total_cost
        assert (
            detail.active_assignment_ids is not None
            and site.active_assignment_ids is not None
        )
        assert site.workflow_assignments is not None
        assert set(detail.active_assignment_ids) == set(site.active_assignment_ids)
        expired_row = next(
            row for row in site.workflow_assignments if row["id"] == expired
        )
        assert expired_row["deadline"] == CUTOFF and expired_row["actions"] == [
            "Reopen"
        ]
        return site.total_cost, site.active_assignment_ids

    cost, active = totals()
    assert cost == 8000 and sent in active and expired not in active
    answer(flow, sent, "Decline")
    cost, active = totals()
    assert cost == 6000 and sent not in active
    flow.act(
        user(flow, 1),
        sent,
        command(
            flow, sent, "Reopen", deadline=CUTOFF + timedelta(days=2), confirmed=True
        ),
    )
    cost, active = totals()
    assert cost == 8000 and sent in active


def test_hr_history_starts_at_acceptance(flow: OfferWorkflow) -> None:
    from backend.api.academics.hiring_offers import history

    id = issue(flow)
    assert len(history(id, user(flow, 1), flow)["versions"]) == 1
    with pytest.raises(HTTPException) as error:
        history(id, user(flow, 3), flow)
    assert error.value.status_code == 403
    answer(flow, id)
    assert history(id, user(flow, 3), flow)["versions"][0]["decision"] == "Accept"


def test_coordinator_can_read_course_applicants_but_ranking_is_site_scoped(
    flow: OfferWorkflow,
) -> None:
    from backend.entities import PermissionEntity
    from backend.services.exceptions import UserPermissionException

    service = HiringService(flow.db, flow.permissions)
    lead = user(flow, 1)
    view = service.get_status(lead, 7)
    assert view.can_rank is False
    assert len(service.get_course_site_hiring_status_csv(lead, 7)) >= 1
    with pytest.raises(UserPermissionException):
        service.update_status(lead, 7, view)
    # A delegate may rank for the granted course only.
    delegate = user(flow, 9)
    flow.db.add(
        PermissionEntity(
            user_id=delegate.id, action="hiring.rank", resource="course_site/7"
        )
    )
    flow.db.commit()
    assert service.get_status(delegate, 7).can_rank
    with pytest.raises(UserPermissionException):
        service.get_status(delegate, 2)


def test_personal_offer_inbox_and_home_notice_are_owner_scoped(
    flow: OfferWorkflow, monkeypatch: pytest.MonkeyPatch
) -> None:
    from backend.api.academics.hiring_offers import mine, my_offer_summary

    student = user(flow, 7)
    create(flow)
    issued = issue(flow)
    issue(flow, student=8)

    def read(pending: bool = False) -> list[schema.StudentOffer]:
        return mine(term_id=None, pending_only=pending, subject=student, flow=flow)

    assert my_offer_summary(student, flow) == {"pending": 1, "historical": 0}
    assert my_offer_summary(user(flow, 9), flow) == {"pending": 0, "historical": 0}
    assert [x["id"] for x in read()] == [issued]
    assert [x["term_name"] for x in read(True)] == ["Spring 2027"]
    monkeypatch.setattr(offer_records, "now", lambda: CUTOFF)
    assert read(True) == []
    assert my_offer_summary(student, flow) == {"pending": 0, "historical": 1}
    assert read()[0]["status"] == "Offer Expired"


def test_personal_profile_contains_only_current_open_offer_notices(
    flow: OfferWorkflow, monkeypatch: pytest.MonkeyPatch
) -> None:
    from backend.api.profile import read_profile
    from backend.services.user import UserService

    service = UserService(flow.db, PermissionService(flow.db))
    student = user(flow, 7)

    def notices(pid: int, onyen: str) -> list[PendingTAOffer]:
        return read_profile((pid, onyen), service).pending_ta_offers

    assert notices(799999999, "newuser") == []
    create(flow)
    later = issue(flow, site=2)
    earlier = create(flow, site=3)
    deadline = CUTOFF - timedelta(days=1)
    lead = user(flow, 1)
    flow.act(lead, earlier, command(flow, earlier, "Send", deadline=deadline))
    issue(flow, site=4, student=8)

    def personal() -> list[PendingTAOffer]:
        return notices(student.pid, student.onyen)

    assert [notice.model_dump() for notice in personal()] == [
        {"id": earlier, "course": "COMP 301", "deadline": deadline},
        {"id": later, "course": "COMP 210", "deadline": CUTOFF},
    ]
    answer(flow, earlier)
    assert [notice.id for notice in personal()] == [later]
    monkeypatch.setattr(offer_records, "now", lambda: CUTOFF)
    assert personal() == []


def test_profile_counts_appointments_across_terms_and_revisions(
    flow: OfferWorkflow, monkeypatch: pytest.MonkeyPatch
) -> None:
    from backend.api.academics.hiring_offers import mine, my_offer_summary

    enable_offers(flow.db, "26F", CUTOFF)
    flow.db.commit()
    fall = flow.create(
        user(flow, 1),
        NewDraft(
            command_key=uuid4(), term_id="26F", course_site_id=20, user_id=7, level_id=1
        ),
    )["id"]
    flow.act(user(flow, 1), fall, command(flow, fall, "Send", deadline=CUTOFF))
    answer(flow, fall)
    spring = issue(flow)
    flow.act(
        user(flow, 1),
        spring,
        command(flow, spring, "Change Hiring Level", terms={"level_id": 2}),
    )
    assert my_offer_summary(user(flow, 7), flow) == {"pending": 1, "historical": 1}
    assert {r["term_name"] for r in mine(None, False, user(flow, 7), flow)} == {
        "Fall 2026",
        "Spring 2027",
    }
    monkeypatch.setattr(offer_records, "now", lambda: CUTOFF)
    assert my_offer_summary(user(flow, 7), flow) == {"pending": 0, "historical": 2}


@pytest.mark.parametrize(
    ("kind", "program", "expected", "loads"),
    [
        ("new_uta", "CS Major (BS)", "10h paid", {0.5, 1.0}),
        ("returning_uta", "BS/MS", "10h paid", {0.5, 1.0}),
        ("gta", "PhD", "1.0 PhD TA", {0.5, 1.0}),
        ("gta", "PhD (ABD)", "1.0 PhD (ABD) TA", {1.0, 1.5}),
        ("gta", "MS", "1.0 MS TA", {0.5, 1.0}),
        ("gta", "BS/MS", "1.0 MS TA", {0.5, 1.0}),
        ("gta", None, None, set()),
    ],
)
def test_desired_level_matches_application_and_active_term_catalog(
    flow: OfferWorkflow,
    kind: str,
    program: str | None,
    expected: str | None,
    loads: set[float],
) -> None:
    from backend.entities import ApplicationEntity

    service = HiringService(flow.db, flow.permissions)
    review = service.get_status(user(flow, 5), 7).preferred[0]
    application = flow.db.get_one(ApplicationEntity, review.application_id)
    application.type, application.program_pursued = kind, program
    for name, active, catalog in [
        ("Legacy rate", True, "legacy"),
        ("Former rate", False, "all"),
    ]:
        flow.db.add(
            HiringLevelEntity(
                title=name,
                is_active=active,
                catalog=catalog,
                classification=Level.UG,
                salary=900,
                load=2,
            )
        )
    flow.db.commit()
    review = service.get_status(user(flow, 5), 7).preferred[0]
    assert review.desired_level_id is None
    assert {choice.load for choice in review.level_options} == loads
    assert [choice.load for choice in review.level_options] == sorted(
        choice.load for choice in review.level_options
    )
    if kind in {"new_uta", "returning_uta"}:
        assert [
            choice.title for choice in review.level_options if choice.load == 0.5
        ] == ["5h credit", "5h paid"]
    assert (
        next(
            (
                choice.title
                for choice in review.level_options
                if choice.id == review.default_level_id
            ),
            None,
        )
        == expected
    )
    if program in {"PhD", "PhD (ABD)"}:
        assert all(
            ("ABD" in choice.title) == ("ABD" in program)
            for choice in review.level_options
        )


def test_desired_level_is_an_optional_site_scoped_override(flow: OfferWorkflow) -> None:
    service = HiringService(flow.db, flow.permissions)
    instructor, coordinator = user(flow, 5), user(flow, 1)
    status = service.get_status(instructor, 7)
    review = status.preferred[0]
    assert review.id is not None
    half = next(l.id for l in review.level_options if l.load == 0.5)
    with pytest.raises(HTTPException) as denied:
        service.set_desired_level(coordinator, 7, review.id, half)
    assert denied.value.status_code == 403
    with pytest.raises(HTTPException) as other_site:
        service.set_desired_level(instructor, 1, review.id, half)
    assert other_site.value.status_code == 404
    with pytest.raises(HTTPException) as wrong_program:
        phd = flow.db.scalar(
            select(HiringLevelEntity).where(HiringLevelEntity.title == "1.0 PhD TA")
        )
        assert phd is not None
        service.set_desired_level(instructor, 7, review.id, phd.id)
    assert wrong_program.value.status_code == 422
    assert service.set_desired_level(instructor, 7, review.id, half) == half
    # A rank or note change from a board loaded before the override does not erase it.
    review.notes = "Strong applicant"
    assert (
        service.update_status(instructor, 7, status).preferred[0].desired_level_id
        == half
    )
    assert (
        service.get_hiring_admin_course_overview(coordinator, 7)
        .reviews[0]
        .desired_level_id
        == half
    )
    assert (
        service.set_desired_level(instructor, 7, review.id, review.default_level_id)
        is None
    )
    service.set_desired_level(instructor, 7, review.id, half)
    flow.db.get_one(HiringLevelEntity, half).is_active = False
    flow.db.commit()
    with pytest.raises(HTTPException) as inactive:
        service.set_desired_level(instructor, 7, review.id, half)
    assert inactive.value.status_code == 422
    result = service.get_hiring_admin_course_overview(coordinator, 7).reviews[0]
    assert (
        result.desired_level_id is None
        and result.default_level_id == review.default_level_id
    )


def test_only_the_chosen_level_sets_offer_terms(flow: OfferWorkflow) -> None:
    id = issue(flow)
    terms = flow.db.get_one(HiringAssignmentEntity, id).offers[0].terms
    assert (terms["level"], terms["load"], terms["compensation"]) == (
        "10h paid",
        1,
        "2000.00",
    )
    assert "hours" not in terms
    with pytest.raises(ValidationError):
        command(
            flow,
            id,
            "Change Hiring Level",
            terms={"level_id": 1, "weekly_hours": 5},
        )


def test_instructor_sees_only_higher_ranked_sections_and_their_instructors(
    flow: OfferWorkflow,
) -> None:
    from sqlalchemy import delete
    from backend.entities import ApplicationReviewEntity
    from backend.entities.academics import SectionEntity, SectionMemberEntity
    from backend.entities.section_application_table import (
        section_application_table as choices,
    )
    from backend.models.roster_role import RosterRole
    from backend.services.exceptions import UserPermissionException

    db = flow.db
    service = HiringService(db, flow.permissions)
    instructor = user(flow, 5)
    review = db.scalar(
        select(ApplicationReviewEntity).where(
            ApplicationReviewEntity.course_site_id == 7
        )
    )

    assert review is not None

    def section(site: int, number: str = "001") -> SectionEntity:
        return db.scalars(
            select(SectionEntity).where(
                SectionEntity.course_site_id == site, SectionEntity.number == number
            )
        ).one()

    first, current = section(1, "002"), section(7)
    unstaffed = SectionEntity(
        course_site_id=4, term_id="27S", course_id="COMP455", number="099"
    )
    db.add_all(
        [
            unstaffed,
            SectionMemberEntity(
                section=first, user_id=5, member_role=RosterRole.INSTRUCTOR
            ),
            SectionMemberEntity(section=first, user_id=8, member_role=RosterRole.GTA),
        ]
    )
    db.flush()
    db.execute(delete(choices).where(choices.c.application_id == review.application_id))
    for rank, choice in enumerate([first, unstaffed, current, section(1)]):
        db.execute(
            choices.insert().values(
                section_id=choice.id,
                application_id=review.application_id,
                preference=rank,
            )
        )
    db.commit()
    assert service.get_status(instructor, 7).preferred[0].applicant_course_ranking == 3
    higher = service.get_higher_ranked_selections(instructor, 7, review.id)
    assert [(h.rank, h.course) for h in higher] == [
        (1, "COMP 211-002"),
        (2, "COMP 455-099"),
    ]
    assert [(i.name, i.email) for i in higher[0].instructors] == [
        ("Cole Instructor", "cole@example.edu"),
        ("Ina Instructor", "ina@example.edu"),
    ]
    assert higher[1].instructors == []
    assert service.get_higher_ranked_selections(user(flow, 1), 7, review.id) == higher
    first_review = service.get_status(instructor, 1).not_processed[0]
    assert first_review.id is not None and first_review.applicant_course_ranking == 1
    assert service.get_higher_ranked_selections(instructor, 1, first_review.id) == []
    with pytest.raises(HTTPException) as wrong_course:
        service.get_higher_ranked_selections(instructor, 1, review.id)
    assert wrong_course.value.status_code == 404
    with pytest.raises(UserPermissionException):
        service.get_higher_ranked_selections(user(flow, 8), 7, review.id)
    db.execute(
        choices.update()
        .where(
            choices.c.section_id == current.id,
            choices.c.application_id == review.application_id,
        )
        .values(preference=None)
    )
    db.commit()
    assert (
        service.get_status(instructor, 7).preferred[0].applicant_course_ranking is None
    )
    assert service.get_higher_ranked_selections(instructor, 7, review.id) == []


def test_section_one_shares_readiness_without_completing_hiring_or_exposing_peer_history(
    flow: OfferWorkflow,
) -> None:
    from backend.api.academics.hiring_offers import history, roster_rows
    from backend.entities import PermissionEntity
    from backend.models.academics.hiring.offer_workflow import Onboarding
    from backend.services.exceptions import UserPermissionException

    hr = user(flow, 3)
    first, second, late, credit = (
        issue(flow, site=i, level=3 if i == 4 else 1) for i in (1, 2, 3, 4)
    )
    for id in (first, second, credit):
        answer(flow, id)

    def view(
        id: int, audience: schema.Audience
    ) -> schema.StudentOffer | schema.StaffPlacement | schema.RosterAssignment:
        return offer_records.views(
            flow.db, [flow.db.get_one(HiringAssignmentEntity, id)], audience, START
        )[0]

    flow.act(
        hr, first, command(flow, first, "Initiate I-9", first_work_on=START.date())
    )
    assert view(late, "admin").get("i9_stage", "missing") is None
    assert view(credit, "admin").get("i9_stage", "missing") is None
    assert view(first, "student").get("first_work_on") == START.date()
    assert view(second, "student").get("section2_due_on") == START.date() + timedelta(
        days=3
    )
    for id in (late, credit):
        assert "section2_due_on" not in view(id, "student")
    assert (
        view(first, "instructor").get("i9_stage")
        == view(first, "admin").get("i9_stage")
        == view(first, "hr").get("i9_stage")
        == "Invitation sent"
    )
    with pytest.raises(UserPermissionException):
        flow.act(
            user(flow, 1),
            first,
            command(flow, first, "Record Section 1 signed", confirmed=True),
        )
    assert not view(first, "student")["cleared_to_start"]
    with pytest.raises(HTTPException):
        flow.act(
            hr,
            first,
            command(flow, first, "Record Section 2 certified", confirmed=True),
        )
    signed = flow.act(
        hr, second, command(flow, second, "Record Section 1 signed", confirmed=True)
    )
    assert signed.get("affected_ids") == [first, second]
    assert answer(flow, late).get("status") == "Awaiting I-9"
    for id in (first, second, late):
        assert (
            view(id, "student")["cleared_to_start"]
            and view(id, "instructor")["cleared_to_start"]
        )
        assert (
            view(id, "instructor").get("i9_stage")
            == view(id, "admin").get("i9_stage")
            == view(id, "hr").get("i9_stage")
            == "Section 1 signed"
        )
        assert view(id, "hr").get("section2_due_on") == START.date() + timedelta(days=3)
        assert view(id, "student").get("section2_due_on") == view(id, "hr").get(
            "section2_due_on"
        )
        assert "first_work_on" not in view(id, "student")
    assert not view(credit, "student")["cleared_to_start"]
    row = flow.db.get_one(HiringAssignmentEntity, first)
    # A delegated roster reader can see the group, but only a supervisor or
    # hiring administrator sees the I-9 milestone behind the instructor badge.
    flow.db.add(
        PermissionEntity(
            user_id=10,
            action="hiring.get_assignments",
            resource=f"course_site/{row.course_site_id}",
        )
    )
    flow.db.flush()
    roster = HiringService(flow.db, flow.permissions)
    instructor_row = roster_rows(flow, roster, user(flow, 6), row.course_site, "", "")[
        0
    ]
    delegated_row = roster_rows(flow, roster, user(flow, 10), row.course_site, "", "")[
        0
    ]
    assert instructor_row.get("i9_stage") == "Section 1 signed"
    assert delegated_row.get("assignment_group") == "Cleared to Work"
    assert "i9_stage" not in delegated_row
    flow.onboarding(
        hr,
        first,
        Onboarding(
            command_key=uuid4(),
            revision=row.revision,
            notes="Private case note",
            position_number="007",
        ),
    )
    payload = history(first, user(flow, 6), flow)
    assert "Private case note" not in str(payload) and "affected_ids" not in str(
        payload
    )
    assert "position_number" not in str(payload) and "Create Draft" not in str(payload)
    assert payload["i9_stage"] == "Section 1 signed"
    assert history(late, hr, flow)["i9_stage"] == "Section 1 signed"
    assert history(credit, hr, flow)["i9_stage"] is None
    assert payload["cleared_to_start"] and any(
        e["action"] == "Record Section 1 signed" for e in payload["events"]
    )
    assert "Private case note" in str(history(first, hr, flow))
    for actor, id in [
        (6, second),
        (7, first),
        (10, first),
        (6, create(flow, student=8)),
    ]:
        with pytest.raises(HTTPException) as err:
            history(id, user(flow, actor), flow)
        assert err.value.status_code == 403
    flow.act(
        hr, second, command(flow, second, "Record Section 2 certified", confirmed=True)
    )
    flow.act(hr, first, command(flow, first, "Complete paid hiring"))
    assert view(second, "hr")["status"] == "Student Accepted"
    for id in (first, second, late):
        assert "section2_due_on" not in view(id, "student")
    assert history(first, user(flow, 6), flow)["i9_stage"] == "Section 2 certified"
    for id in (first, second, late):
        flow.db.get_one(HiringAssignmentEntity, id).ends_on = START.date() - timedelta(
            days=1
        )
    flow.db.commit()
    rehire = issue(flow, site=5)
    answer(flow, rehire)
    assert (
        view(rehire, "hr").get("i9_stage") == "Needs review"
        and not view(rehire, "student")["cleared_to_start"]
    )
    flow.act(hr, rehire, command(flow, rehire, "Confirm existing I-9", confirmed=True))
    assert (
        view(rehire, "hr")["cleared_to_start"]
        and view(rehire, "hr")["status"] == "Student Accepted"
    )


def test_hr_queue_combines_filters_and_keeps_partial_saves_and_invitations_idempotent(
    flow: OfferWorkflow,
) -> None:
    from backend.services.academics import hr_appointments
    from backend.api.academics.hiring_offers import bulk_updates
    from backend.models.academics.hiring.offer_workflow import PayrollEdit, Invitation

    first, peer, other = issue(flow), issue(flow, site=2), issue(flow, student=8)
    for id in (first, peer, other):
        answer(flow, id)
    hr = user(flow, 3)
    filters: schema.AppointmentQuery = {
        "scope": "paid",
        "course": "COMP 211",
        "instructor": "cole@example.edu",
        "filter": "710000007",
        "missing": True,
    }

    def read(filters: schema.AppointmentQuery) -> schema.AppointmentPage:
        return hr_appointments.appointment_page(flow, hr, "27S", filters, 0, 25)

    page = read(filters)
    assert (
        page.get("total") == 3
        and page["length"] == 1
        and page["items"][0].get("covered_count") == 2
    )
    options = hr_appointments.filter_options(flow, hr, "27S")
    assert {i["value"] for i in options["instructors"]} == {
        "ina@example.edu",
        "cole@example.edu",
    }
    assert read({**filters, "course": "COMP 210"})["items"] == []
    edits = [
        PayrollEdit(
            id=id,
            revision=flow.db.get_one(HiringAssignmentEntity, id).revision
            + (id == other),
            command_key=uuid4(),
            position_number="00073",
        )
        for id in (first, other)
    ]
    results = bulk_updates("27S", edits, hr, flow)
    assert results[0].get("error") is None and results[1].get("code") == 409
    assert bulk_updates("27S", edits, hr, flow) == results
    row = read({**filters, "filter": "00073"})["items"][0]
    assert (
        row["id"] == first and row["position_number"] == "00073" and row["epar"] == ""
    )
    assert row["offer_id"] is not None
    item = Invitation(
        id=first,
        revision=row["revision"],
        command_key=uuid4(),
        offer_id=row["offer_id"],
    )
    sent = bulk_updates("27S", [item], hr, flow)
    assert sent[0].get("affected_ids") == [first, peer]
    assert bulk_updates("27S", [item], hr, flow) == sent
    assert read({"scope": "paid", "stage": "Invitation sent"})["length"] == 2
    from backend.services.exceptions import UserPermissionException

    with pytest.raises(UserPermissionException):
        bulk_updates("27S", edits, user(flow, 10), flow)
    with pytest.raises(HTTPException):
        hr_appointments.appointment_page(
            flow, user(flow, 10), "27S", {"stage": "Invitation sent"}, 0, 25
        )


def test_bulk_existing_i9_limits_coverage_to_eligible_paid_appointments(
    flow: OfferWorkflow,
) -> None:
    from backend.api.academics.hiring_offers import bulk_existing_i9
    from backend.models.academics.hiring.offer_workflow import ExistingI9Confirmation

    hr = user(flow, 3)
    first, peer, credit = issue(flow), issue(flow, site=2), issue(flow, site=3, level=3)
    invited, unchecked, stale = (issue(flow, student=student) for student in (8, 9, 31))
    opened = issue(flow, student=32)
    for id in (first, peer, credit, invited, unchecked, stale):
        answer(flow, id)
    flow.act(hr, invited, command(flow, invited, "Initiate I-9"))

    def entry(id: int, *, confirmed: bool = True) -> ExistingI9Confirmation:
        row = flow.db.get_one(HiringAssignmentEntity, id)
        return ExistingI9Confirmation(
            id=id,
            revision=row.revision,
            offer_id=row.offers[-1].id,
            command_key=uuid4(),
            confirmed=confirmed,
        )

    stale_item = entry(stale)
    flow.act(hr, stale, command(flow, stale, "Record HR start", occurred_at=START))
    items = [
        entry(first),
        entry(credit),
        entry(invited),
        entry(unchecked, confirmed=False),
        stale_item,
        entry(opened),
    ]
    results = bulk_existing_i9("27S", items, hr, flow)
    assert results[0].get("affected_ids") == [first, peer]
    assert [r.get("code") for r in results[1:]] == [409, 409, 422, 409, 404]
    assert bulk_existing_i9("27S", items, hr, flow) == results
    assert (
        flow.db.get_one(HiringAssignmentEntity, peer).i9_record_id
        == flow.db.get_one(HiringAssignmentEntity, first).i9_record_id
    )
    assert flow.db.get_one(HiringAssignmentEntity, credit).i9_record_id is None
    assert flow.db.get_one(HiringAssignmentEntity, unchecked).i9_record_id is None
    invitation = flow.db.get_one(HiringAssignmentEntity, invited).i9_record
    assert invitation is not None and invitation.stage == "Invitation sent"
    late = issue(flow, site=4)
    answer(flow, late)
    inherited = flow.db.get_one(HiringAssignmentEntity, late).i9_record
    assert inherited is not None and inherited.stage == "Existing I-9 confirmed"


def test_hr_pagination_with_more_than_a_hundred_appointments(
    flow: OfferWorkflow,
) -> None:
    from backend.services.academics.hr_appointments import appointment_page

    # Exercise the production queue against realistic volume with already accepted
    # records. Browser stories separately exercise every step that creates them.
    template = issue(flow)
    answer(flow, template)
    source = flow.db.get_one(HiringAssignmentEntity, template)
    snapshot = source.offers[-1].terms
    for i in range(101):
        person = UserEntity(
            id=1000 + i,
            pid=740000000 + i,
            onyen=f"queue{i}",
            email=f"queue{i}@example.edu",
            first_name="Example",
            last_name=f"Student {i:03d}",
            accepted_community_agreement=True,
        )
        job = HiringAssignmentEntity(
            user=person,
            term_id="27S",
            course_site_id=1,
            hiring_level_id=1,
            status=offer_records.Status.ACCEPTED,
            offer_version=1,
            revision=2,
            created=START.replace(tzinfo=None),
            modified=START.replace(tzinfo=None),
        )
        job.offers.append(
            IssuedOfferEntity(
                version=1,
                issued_by=1,
                issued_at=START,
                initial_deadline=CUTOFF,
                deadline=CUTOFF,
                terms={**snapshot, "student": person.full_name()},
                decision="Accept",
                decided_at=START,
            )
        )
        flow.db.add(job)
    flow.db.commit()
    hr = user(flow, 3)
    pages = [
        appointment_page(flow, hr, "27S", {"scope": "paid", "status": "active"}, i, 50)
        for i in range(3)
    ]
    assert [len(p["items"]) for p in pages] == [50, 50, 2]
    assert all(p.get("total") == p["length"] == 102 for p in pages)
    assert len({r["id"] for p in pages for r in p["items"]}) == 102
    result = appointment_page(
        flow,
        hr,
        "27S",
        {"scope": "paid", "filter": "740000100", "instructor": "ina@example.edu"},
        0,
        25,
    )
    assert result["length"] == 1 and result["items"][0].get("pid") == 740000100


def test_consolidation_preserves_issued_terms_and_original_course_credit(
    flow: OfferWorkflow,
) -> None:
    db = flow.db
    paid = db.get_one(HiringLevelEntity, 1)
    paid.title, paid.catalog = "10h UTA", "offers"
    original = HiringLevelEntity(
        title=paid.title,
        salary=paid.salary,
        load=paid.load,
        classification=Level.UG,
        is_active=True,
        catalog="legacy",
    )
    credit = HiringLevelEntity(
        title="5h UTA via COMP227 for Course Credit",
        salary=0,
        load=0,
        classification=Level.UG,
        is_active=True,
    )
    extra = HiringLevelEntity(
        title="5h UTA via COMP 227",
        salary=0,
        load=0.5,
        classification=Level.UG,
        is_active=True,
        catalog="offers",
        course_credit=True,
    )
    db.add_all([original, credit, extra])
    db.commit()
    original_id, credit_id, extra_id = original.id, credit.id, extra.id
    receipt = answer(flow, issue(flow))
    terms = receipt["terms"].copy()
    for _ in range(2):
        run_migration(db, term_migration.downgrade)
        run_migration(db, term_migration.upgrade)
        db.commit()
    assert db.get(HiringLevelEntity, original_id) is None
    assert db.get_one(HiringLevelEntity, paid.id).catalog == "all"
    assert db.get_one(IssuedOfferEntity, receipt["offer_id"]).decision_terms == terms
    assert db.get(HiringLevelEntity, extra_id) is None
    retained = db.get_one(HiringLevelEntity, credit_id)
    assert (retained.load, retained.course_credit, retained.catalog) == (0, True, "all")
