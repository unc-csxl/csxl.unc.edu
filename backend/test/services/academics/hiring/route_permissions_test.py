"""Exercise the hiring HTTP boundary with real grants and synthetic identities."""

from collections.abc import Iterator
from typing import Protocol

import httpx
import csv
import re
from contextlib import closing
from datetime import datetime, timezone
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from fastapi.routing import APIRoute
from sqlalchemy import select
from sqlalchemy.orm import Session

from backend.api import authentication
from backend.api.academics import hiring_offers
from backend.database import db_session
from backend.entities import (
    ApplicationEntity,
    HiringAssignmentEntity,
    IssuedOfferEntity,
    PermissionEntity,
    RoleEntity,
    UserEntity,
)
from backend.entities.academics.section_entity import SectionEntity
from backend.main import app
from backend.models.academics.hiring.hiring_assignment import HiringAssignmentStatus
from backend.services.academics import offer_records
from backend.test.hiring_stories.seed import actors, enable_offers, terms

DEADLINE = "2026-12-15T05:00:00Z"


class RequestAs(Protocol):
    def __call__(
        self, actor: str | None, method: str, path: str, *, json: object = None
    ) -> httpx.Response: ...


@pytest.fixture
def request_as(
    session: Session, monkeypatch: pytest.MonkeyPatch
) -> Iterator[RequestAs]:
    terms(session)
    enable_offers(session, "27S", datetime.fromisoformat(DEADLINE))
    actors(session)
    session.commit()
    monkeypatch.setattr(
        offer_records, "now", lambda: datetime(2026, 12, 7, tzinfo=timezone.utc)
    )
    monkeypatch.setattr(
        authentication, "_JWT_SECRET", "local-permission-test-signing-key"
    )
    tokens = {
        person.first_name: authentication._generate_token(person.onyen, person.pid)
        for person in session.scalars(select(UserEntity))
    }
    engine = session.get_bind()

    def database() -> Iterator[Session]:
        with Session(engine) as db:
            yield db

    monkeypatch.setitem(app.dependency_overrides, db_session, database)
    # Exercise the production router without starting the background expiry worker.
    with closing(TestClient(app)) as client:

        def request(
            actor: str | None, method: str, path: str, *, json: object = None
        ) -> httpx.Response:
            headers = {"Authorization": f"Bearer {tokens[actor]}"} if actor else {}
            return client.request(method, f"/api/{path}", headers=headers, json=json)

        yield request


def test_offer_routes_declare_their_json_response_shapes() -> None:
    paths = app.openapi()["paths"]
    for route in hiring_offers.api.routes:
        assert isinstance(route, APIRoute)
        for method in route.methods:
            responses = paths[route.path][method.lower()]["responses"]
            for status, response in responses.items():
                body = response.get("content", {}).get("application/json")
                if status.startswith("2") and body is not None:
                    schema = body["schema"]
                    item = (
                        schema.get("items", {})
                        if schema.get("type") == "array"
                        else schema
                    )
                    assert item.keys() & {
                        "$ref",
                        "type",
                        "anyOf",
                        "oneOf",
                        "allOf",
                        "const",
                        "enum",
                    }, (method, route.path, schema)


def test_all_hiring_routes_authenticate_before_serving_private_data(
    request_as: RequestAs,
) -> None:
    # Include future methods on these routers; eligible sections is a public catalog.
    for path, methods in app.openapi()["paths"].items():
        if not path.startswith(
            ("/api/hiring/", "/api/applications/ta", "/api/profile")
        ):
            continue
        resource = re.sub(r"\{[^}]+\}", "1", path.removeprefix("/api/"))
        for method in methods:
            response = request_as(None, method, resource)
            expected = 200 if resource == "applications/ta/eligible-sections" else 401
            assert response.status_code == expected, (method, path, response.text)


def test_staff_reads_exports_and_course_grants(
    request_as: RequestAs, session: Session
) -> None:
    # Course grants can come from roles as well as directly from the user.
    session.add(
        RoleEntity(
            name="211 roster readers",
            users=[session.get_one(UserEntity, 8)],
            permissions=[
                PermissionEntity(
                    action="hiring.get_assignments", resource="course_site/1"
                )
            ],
        )
    )
    session.add(
        PermissionEntity(user_id=9, action="hiring.rank", resource="course_site/1")
    )
    session.add(
        PermissionEntity(
            user_id=31, action="hiring.get_status", resource="course_site/1"
        )
    )
    session.commit()
    participants = {
        "Cece",
        "Tatyana",
        "Reese",
        "Ina",
        "Cole",
        "Maya",
        "Sam",
        "Blair",
        "Quinn",
    }
    leads, staff_summary = {"Cece"}, {"Tatyana", "Reese"}
    for path, allowed in [
        ("admin/27S", leads),
        ("admin/27S/release-drafts", leads),
        ("admin/course/1", leads),
        ("admin/student/710000007/identity", leads),
        ("admin/27S/student/7/assignments", leads),
        ("admin/27S/csv", leads),
        ("admin/27S/comp-227-matches/csv", leads),
        ("level", leads),
        ("hr/27S/i9-date-defaults", {"Tatyana"}),
        ("hr/27S/work-counts", {"Tatyana"}),
        ("hr/changes?term_id=27S", {"Cece", "Tatyana"}),
        ("summary/27S?scope=paid", staff_summary),
        ("summary/27S/csv?scope=paid", staff_summary),
        ("hr/appointment-filters/27S", staff_summary),
        ("1", {"Cece", "Ina", "Cole", "Blair", "Quinn"}),
        ("1/csv", {"Cece", "Ina", "Cole", "Blair", "Quinn"}),
        ("2/csv", {"Cece", "Ina"}),
        ("assignments/1", {"Cece", "Ina", "Cole", "Sam"}),
        ("assignments/1/csv", {"Cece", "Ina", "Cole", "Sam"}),
        ("course/1/navigation", {"Cece", "Ina", "Cole", "Sam", "Blair", "Quinn"}),
        ("course/2/navigation", {"Cece", "Ina"}),
        ("assignments/2/csv", {"Cece", "Ina"}),
        ("summary/unknown/csv", {"Reese"}),
        ("conflict_check/1", set()),
        ("summary/27S/phd_applicants", set()),
    ]:
        for actor in sorted(participants):
            response = request_as(actor, "GET", "hiring/" + path)
            assert response.status_code == (200 if actor in allowed else 403), (
                actor,
                path,
                response.text,
            )
            if actor not in allowed:
                assert response.headers.get("X-CSXL-Permission-Denied") == "true"
    navigation = request_as("Sam", "GET", "hiring/course/1/navigation").json()
    assert not navigation["can_view_preferences"]
    assert navigation["roster"]["staffing"] == {
        "enrollment": 180,
        "undergraduate": 12,
        "graduate": 3,
    }
    assert (
        request_as("Blair", "GET", "hiring/course/1/navigation").json()["roster"]
        is None
    )
    assert not request_as("Quinn", "GET", "hiring/1").json()["can_rank"]
    assert request_as("Blair", "GET", "hiring/1").json()["can_rank"]


def test_instructor_staffing_targets_at_enrollment_cutoffs(
    request_as: RequestAs, session: Session
) -> None:
    section = session.scalars(
        select(SectionEntity).where(SectionEntity.course_site_id == 2)
    ).one()
    for enrollment, undergraduate, graduate in [
        (0, 0, 0),
        (14, 0, 0),
        (15, 1, 0),
        (29, 1, 0),
        (30, 2, 0.5),
        (59, 3, 0.5),
        (60, 4, 1),
        (89, 5, 1),
        (90, 6, 1.5),
    ]:
        section.enrolled = enrollment
        session.commit()
        response = request_as("Ina", "GET", "hiring/course/2/navigation")
        assert response.status_code == 200
        assert not response.json()["has_assignments"]
        target = response.json()["roster"]["staffing"]
        if enrollment:
            assert target == {
                "enrollment": enrollment,
                "undergraduate": undergraduate,
                "graduate": graduate,
            }
        else:
            assert target is None


def test_application_edits_use_persisted_owner_and_scoped_grants(
    request_as: RequestAs, session: Session
) -> None:
    path = "applications/ta"
    application = request_as("Reese", "GET", path + "/user/27S").json()
    resource = f"applications/{application['id']}"
    update = {**application, "user_id": 7, "advisor": "Updated advisor"}
    response = request_as("Maya", "PUT", path, json=update)
    assert response.status_code == 403
    assert request_as("Reese", "GET", path + "/user/27S").json() == application
    session.add_all(
        [
            PermissionEntity(
                user_id=7, action="applications.create", resource=resource
            ),
            PermissionEntity(
                user_id=7, action="applications.update", resource=resource
            ),
        ]
    )
    session.commit()
    assert request_as("Maya", "POST", path, json=application).status_code == 403
    response = request_as("Maya", "PUT", path, json=update)
    assert (
        response.status_code == 200
        and response.json()["user_id"] == application["user_id"]
    )
    assert request_as("Reese", "PUT", path, json=application).status_code == 200


def test_fractional_academic_hours_survive_submission_edit_and_review(
    request_as: RequestAs, session: Session
) -> None:
    path = "applications/ta"
    section = session.scalars(
        select(SectionEntity).where(
            SectionEntity.course_site_id == 1, SectionEntity.number == "001"
        )
    ).one()
    draft = {
        "user_id": 7,
        "term_id": "27S",
        "type": "new_uta",
        "academic_hours": 15.5,
        "preferred_sections": [section.to_catalog_identity_model().model_dump()],
    }
    created = request_as("Maya", "POST", path, json=draft)
    assert created.status_code == 200
    assert created.json()["academic_hours"] == 15.5

    edit = created.json()
    edit["academic_hours"] = 16.25
    updated = request_as("Maya", "PUT", path, json=edit)
    assert updated.status_code == 200
    assert updated.json()["academic_hours"] == 16.25
    saved = request_as("Maya", "GET", path + "/user/27S")
    assert saved.json()["academic_hours"] == 16.25

    reviews = request_as("Ina", "GET", "hiring/1").json()["not_processed"]
    review = next(row for row in reviews if row["application_id"] == edit["id"])
    assert review["application"]["academic_hours"] == 16.25
    export = request_as("Ina", "GET", "hiring/1/csv")
    rows = csv.DictReader(export.text.splitlines())
    exported = next(row for row in rows if row["applicant_name"] == "Maya Student")
    assert exported["academic_hours"] == "16.25"

    del edit["academic_hours"]
    assert request_as("Maya", "PUT", path, json=edit).json()["academic_hours"] == 16.25
    edit["academic_hours"] = None
    assert request_as("Maya", "PUT", path, json=edit).json()["academic_hours"] is None


@pytest.mark.parametrize("kind", ["new_uta", "gta"])
def test_application_save_times_follow_successful_saves(
    kind: str, request_as: RequestAs, session: Session
) -> None:
    path = "applications/ta"
    draft = {"user_id": 7, "term_id": "27S", "type": kind, "preferred_sections": []}
    created = request_as("Maya", "POST", path, json=draft)
    assert created.status_code == 200
    first = created.json()
    assert {"created_at", "updated_at"}.isdisjoint(first)
    record = session.get_one(ApplicationEntity, first["id"])
    submitted = record.created_at
    assert submitted is not None and submitted.utcoffset() is not None
    assert submitted == record.updated_at

    section = session.scalars(
        select(SectionEntity).where(SectionEntity.course_site_id == 1)
    ).first()
    assert section is not None
    # Even if a client supplies dates, the database timestamps the ranking-only save.
    edit = {
        **draft,
        "id": first["id"],
        "preferred_sections": [section.to_catalog_identity_model().model_dump()],
        "created_at": "2000-01-01T00:00:00Z",
        "updated_at": "2000-01-01T00:00:00Z",
    }
    response = request_as("Maya", "PUT", path, json=edit)
    assert response.status_code == 200
    saved = response.json()
    assert {"created_at", "updated_at"}.isdisjoint(saved)
    session.refresh(record)
    modified = record.updated_at
    assert record.created_at == submitted
    assert modified is not None and modified > submitted
    assert request_as("Maya", "GET", path + "/user/27S").json() == saved

    reviews = request_as("Ina", "GET", "hiring/1").json()["not_processed"]
    review = next(
        row["application"] for row in reviews if row["application_id"] == first["id"]
    )
    assert datetime.fromisoformat(review["created_at"]) == submitted
    assert datetime.fromisoformat(review["updated_at"]) == modified


def test_pretracking_application_records_only_its_next_save(
    request_as: RequestAs, session: Session
) -> None:
    path = "applications/ta"
    original = request_as("Reese", "GET", path + "/user/27S").json()
    application = session.get(ApplicationEntity, original["id"])
    assert application is not None
    application.created_at = None
    application.updated_at = None
    session.commit()
    historical = request_as("Reese", "GET", path + "/user/27S").json()
    assert {"created_at", "updated_at"}.isdisjoint(historical)

    response = request_as("Reese", "PUT", path, json=historical)
    assert response.status_code == 200
    created_at, updated_at = session.execute(
        select(ApplicationEntity.created_at, ApplicationEntity.updated_at).where(
            ApplicationEntity.id == original["id"]
        )
    ).one()
    assert created_at is None
    assert updated_at is not None and updated_at.utcoffset() is not None


def test_hiring_writes_require_the_grant_for_that_operation(
    request_as: RequestAs, session: Session
) -> None:
    command = {"command_key": str(uuid4()), "revision": 1}
    level = request_as("Cece", "GET", "hiring/level").json()[0]
    preferences = request_as("Cole", "GET", "hiring/1").json()
    review = preferences["not_processed"][0]["id"]
    assignment = {
        "id": 1,
        "user_id": 7,
        "term_id": "26F",
        "course_site_id": 20,
        "level": level,
        "status": "Final",
        "notes": "",
        "epar": "",
        "position_number": "",
        "i9": False,
        "created": DEADLINE,
        "modified": DEADLINE,
    }
    for actor in ("Maya", "Reese", "Tatyana", "Cole"):
        for method, path, body in [
            ("PUT", "admin/27S/settings", {"default_deadline": DEADLINE}),
            ("PUT", "admin/26F/finalize_commits", None),
            ("PATCH", "assignment/1/draft", {**command, "level_id": level["id"]}),
            ("DELETE", "assignment/1", None),
            ("POST", "assignment", assignment),
            ("PUT", "assignment", assignment),
            ("POST", "level", level),
            ("PUT", "level", level),
        ]:
            response = request_as(actor, method, "hiring/" + path, json=body)
            assert response.status_code == 403, (actor, method, path, response.text)
    for actor in ("Maya", "Reese", "Cece", "Tatyana"):
        assert request_as(actor, "PUT", "hiring/1", json=preferences).status_code == 403
        assert (
            request_as(
                actor,
                "PATCH",
                f"hiring/1/reviews/{review}/level",
                json={"desired_level_id": None},
            ).status_code
            == 403
        )
    for actor in ("Maya", "Reese", "Cece", "Cole"):
        response = request_as(
            actor,
            "POST",
            "hiring/hr/changes/1/actions",
            json={**command, "action": "Claim"},
        )
        assert response.status_code == 403
    assert request_as("Cole", "PUT", "hiring/1", json=preferences).status_code == 200
    for term in ("27S", "26F"):
        assert (
            request_as(
                "Maya", "GET", f"hiring/hr/appointment-filters/{term}"
            ).status_code
            == 403
        )
    session.add_all(
        [
            PermissionEntity(
                user_id=2,
                action="hiring.create_missing_course_sites_for_term",
                resource="course_sites/term:27S",
            ),
            PermissionEntity(
                user_id=2,
                action="hiring.get_phd_applicants",
                resource="course_sites/term:27S",
            ),
        ]
    )
    session.commit()
    for term, expected in [("27S", 200), ("26F", 403)]:
        assert (
            request_as(
                "Montek", "POST", f"hiring/create_sites?term_id={term}"
            ).status_code
            == expected
        )
        assert (
            request_as(
                "Montek", "GET", f"hiring/summary/{term}/phd_applicants"
            ).status_code
            == expected
        )


def test_offer_ownership_staff_writes_and_payroll_visibility(
    request_as: RequestAs, session: Session
) -> None:
    def create_draft(actor: str, student: int) -> httpx.Response:
        return request_as(
            actor,
            "POST",
            "hiring/assignment",
            json={
                "command_key": str(uuid4()),
                "term_id": "27S",
                "course_site_id": 1,
                "user_id": student,
                "level_id": 1,
            },
        )

    for actor in ("Maya", "Ina", "Tatyana", "Reese"):
        assert create_draft(actor, 7).status_code == 403
    draft = create_draft("Cece", 7).json()
    assignment = f"hiring/assignment/{draft['id']}"
    command = {"command_key": str(uuid4()), "revision": draft["revision"]}
    for actor in ("Tatyana", "Reese", "Ina", "Maya"):
        assert request_as(actor, "GET", assignment + "/history").status_code == 403
        assert (
            request_as(
                actor,
                "POST",
                assignment + "/actions",
                json={**command, "action": "Send", "deadline": DEADLINE},
            ).status_code
            == 403
        )
    sent = request_as(
        "Cece",
        "POST",
        assignment + "/actions",
        json={**command, "action": "Send", "deadline": DEADLINE},
    )
    assert sent.status_code == 200, sent.text
    offer = request_as("Maya", "GET", "hiring/offers/mine").json()[0]
    for path in ("user/maya", "user?q=Maya"):
        directory = request_as("Sam", "GET", path)
        assert (
            directory.status_code == 200 and "pending_ta_offers" not in directory.text
        )
    catalog = request_as(None, "GET", "academics/term/27S")
    assert catalog.status_code == 200 and catalog.json()["hiring_deadline"]
    assert "Maya" not in catalog.text and "pending_ta_offers" not in catalog.text
    assert request_as("Tatyana", "GET", "hiring/summary/27S").json()["items"] == []
    assert [
        notice["id"]
        for notice in request_as("Maya", "GET", "profile").json()["pending_ta_offers"]
    ] == [draft["id"]]
    command = {"command_key": str(uuid4()), "revision": offer["revision"]}
    invite = {**command, "offer_id": offer["offer_id"], "action": "Initiate I-9"}
    assert (
        request_as("Tatyana", "POST", assignment + "/actions", json=invite).status_code
        == 404
    )
    for path in (assignment, "hiring/assignment/0"):
        response = request_as(
            "Tatyana",
            "PATCH",
            path + "/onboarding",
            json={**command, "notes": "Unaccepted"},
        )
        assert (response.status_code, response.json()) == (
            404,
            {"detail": "Appointment not found."},
        )
    decision = f"hiring/offers/{offer['offer_id']}/decision"
    session.add(PermissionEntity(user_id=2, action="*", resource="*"))
    session.commit()
    missing = request_as(
        "Sam", "PUT", "hiring/offers/0/decision", json={**command, "decision": "Accept"}
    )
    assert missing.status_code == 404
    for actor in ("Cece", "Tatyana", "Reese", "Ina", "Sam", "Montek"):
        assert request_as(actor, "GET", "hiring/offers/mine").json() == []
        assert request_as(actor, "GET", "profile").json()["pending_ta_offers"] == []
        response = request_as(
            actor, "PUT", decision, json={**command, "decision": "Accept"}
        )
        assert response.status_code == 404 and response.json() == missing.json()
    # A receipt must preserve the original terms, including fields from a prior version.
    issued = session.get_one(IssuedOfferEntity, offer["offer_id"])
    issued.terms = {**issued.terms, "hours": 10}
    session.commit()
    accepted = request_as(
        "Maya", "PUT", decision, json={**command, "decision": "Accept"}
    )
    assert accepted.status_code == 200, accepted.text
    assert accepted.json()["terms"]["hours"] == 10
    receipt = request_as("Maya", "GET", "hiring/offers/mine").json()[0]["receipts"][0]
    assert receipt["terms"] == accepted.json()["terms"]
    for path in ("hiring/summary/27S", "hiring/summary/27S?scope=paid"):
        summary = request_as("Reese", "GET", path).json()["items"][0]
        assert not summary["actions"] and not summary["receipts"]
        assert set(summary).isdisjoint({"i9_stage", "first_work_on", "section2_due_on"})
    payroll = {
        "command_key": str(uuid4()),
        "revision": accepted.json()["revision"],
        "position_number": "TEST-POS",
        "epar": "TEST-EPAR",
        "notes": "Private payroll memo",
    }
    for actor in ("Cece", "Reese", "Ina", "Maya"):
        assert (
            request_as(
                actor, "PATCH", assignment + "/onboarding", json=payroll
            ).status_code
            == 403
        )
        for batch in ("payroll-edits", "invitations", "existing-i9-confirmations"):
            denied = request_as(actor, "POST", "hiring/hr/27S/" + batch, json=[])
            assert (
                denied.status_code == 403
                and denied.headers.get("X-CSXL-Permission-Denied") == "true"
            )
    assert (
        request_as(
            "Tatyana", "PATCH", assignment + "/onboarding", json=payroll
        ).status_code
        == 200
    )
    for actor in ("Maya", "Reese", "Sam"):
        hidden = request_as(actor, "GET", assignment + "/history")
        missing = request_as(actor, "GET", "hiring/assignment/0/history")
        assert hidden.status_code == missing.status_code == 403
        assert hidden.json() == missing.json()
    for actor in ("Ina", "Cole", "Cece", "Tatyana"):
        history = request_as(actor, "GET", assignment + "/history")
        assert history.status_code == 200
        assert ("Private payroll memo" in history.text) == (actor == "Tatyana")
        version = history.json()["versions"][0]
        if actor in {"Ina", "Cole"}:
            assert "issued_by" not in version
            assert set(version["decision_terms"]) == {
                "course",
                "level",
                "credit",
                "compensation",
                "load",
            }
        else:
            assert version["decision_terms"] == receipt["terms"]
    for actor, path in [
        ("Ina", "hiring/assignments/1"),
        ("Cole", assignment + "/history"),
        ("Maya", "hiring/offers/mine"),
    ]:
        response = request_as(actor, "GET", path)
        assert response.status_code == 200
        assert all(
            value not in response.text
            for value in ("TEST-POS", "TEST-EPAR", "Private payroll memo")
        )
    hr_queue = request_as("Tatyana", "GET", "hiring/summary/27S").json()["items"][0]
    existing_path = "hiring/hr/27S/existing-i9-confirmations"
    item = {
        "id": draft["id"],
        "revision": hr_queue["revision"],
        "offer_id": hr_queue["offer_id"],
        "command_key": str(uuid4()),
    }
    assert request_as("Tatyana", "POST", existing_path, json=[item]).status_code == 422
    asserted = [{**item, "confirmed": True}]
    result = request_as("Tatyana", "POST", existing_path, json=asserted)
    assert result.status_code == 200 and result.json()[0]["affected_ids"] == [
        draft["id"]
    ]
    assert (
        request_as("Tatyana", "POST", existing_path, json=asserted).json()
        == result.json()
    )
    assert (
        request_as("Tatyana", "GET", "hiring/summary/27S").json()["items"][0][
            "i9_stage"
        ]
        == "Existing I-9 confirmed"
    )
    # A separately delegated conflict checker sees matching information only.
    session.add(
        PermissionEntity(user_id=9, action="hiring.conflict_check", resource="*")
    )
    session.commit()
    application = request_as(
        "Maya",
        "POST",
        "applications/ta",
        json={
            "term_id": "27S",
            "user_id": 7,
            "type": "new_uta",
            "preferred_sections": [],
        },
    )
    assert application.status_code == 200
    check = request_as(
        "Blair", "GET", f"hiring/conflict_check/{application.json()['id']}"
    )
    assert check.status_code == 200
    assert set(check.json()["assignments"][0]) == {
        "id",
        "course",
        "course_site_id",
        "instructors",
        "level",
        "status",
    }


def test_course_move_follows_the_offer_and_requires_a_payroll_owner_after_hr_work(
    request_as: RequestAs,
) -> None:
    draft = request_as(
        "Cece",
        "POST",
        "hiring/assignment",
        json={
            "command_key": str(uuid4()),
            "term_id": "27S",
            "course_site_id": 1,
            "level_id": 1,
            "user_id": 7,
        },
    ).json()
    row_id = draft["id"]
    assignment = f"hiring/assignment/{row_id}"
    actions = assignment + "/actions"
    sent = request_as(
        "Cece",
        "POST",
        actions,
        json={
            "action": "Send",
            "command_key": str(uuid4()),
            "revision": draft["revision"],
            "deadline": DEADLINE,
        },
    )
    assert sent.status_code == 200, sent.text
    mine = "hiring/offers/mine"
    original = request_as("Maya", "GET", mine).json()[0]
    move = {
        "action": "Reassign Course",
        "command_key": str(uuid4()),
        "course_site_id": 2,
        "revision": original["revision"],
        "offer_id": original["offer_id"],
    }
    for actor in ("Maya", "Ina", "Reese", "Tatyana"):
        assert request_as(actor, "POST", actions, json=move).status_code == 403
    for invalid in (
        {"course_site_id": 1},
        {"course_site_id": 20},
        {"terms": {"level_id": 2}},
    ):
        assert (
            request_as("Cece", "POST", actions, json={**move, **invalid}).status_code
            == 422
        )
    assert request_as("Cece", "POST", actions, json=move).status_code == 200
    offer = request_as("Maya", "GET", mine).json()[0]
    assert offer["id"] == row_id and offer["offer_updated"]
    assert offer["terms"] == {
        **original["terms"],
        "course": "COMP 210",
        "instructors": [{"name": "Ina Instructor", "email": "ina@example.edu"}],
    }
    for key in ("offer_id", "version", "deadline", "status"):
        assert offer[key] == original[key]
    notice = request_as("Maya", "GET", "profile").json()["pending_ta_offers"][0]
    assert notice["course"] == "COMP 210"
    assert request_as("Cole", "GET", "hiring/assignments/1").json()["items"] == []
    assert request_as("Cole", "GET", assignment + "/history").status_code == 403
    assert (
        request_as("Ina", "GET", "hiring/assignments/2").json()["items"][0]["id"]
        == row_id
    )
    event = request_as("Ina", "GET", assignment + "/history").json()["events"][-1]
    assert (event["action"], event["actor"], event["details"]) == (
        "Reassign Course",
        "Cece Coordinator",
        {"previous_course": "COMP 211", "new_course": "COMP 210"},
    )
    decision = f"hiring/offers/{offer['offer_id']}/decision"
    accept = {
        "command_key": str(uuid4()),
        "revision": original["revision"],
        "decision": "Accept",
    }
    assert request_as("Maya", "PUT", decision, json=accept).status_code == 409
    signed = request_as(
        "Maya", "PUT", decision, json={**accept, "revision": offer["revision"]}
    ).json()
    assert signed["terms"] == offer["terms"]
    queue = "hiring/hr/changes?term_id=27S"
    counts = "hiring/hr/27S/work-counts"
    assert request_as("Tatyana", "GET", counts).json() == {
        "appointments": 1,
        "payroll_changes": 0,
    }
    assert request_as("Tatyana", "GET", queue).json()["items"] == []

    # A payroll field edit is HR work even when HR has not explicitly recorded a start.
    edited = request_as(
        "Tatyana",
        "PATCH",
        assignment + "/onboarding",
        json={
            "command_key": str(uuid4()),
            "revision": signed["revision"],
            "epar": "SYNTHETIC-7",
        },
    ).json()
    second_move = {
        **move,
        "command_key": str(uuid4()),
        "revision": edited["revision"],
        "course_site_id": 3,
    }
    moved = request_as("Cece", "POST", actions, json=second_move).json()
    assert request_as("Cece", "POST", actions, json=second_move).json() == moved
    current = request_as("Maya", "GET", mine).json()[0]
    assert current["terms"]["course"] == "COMP 301" and current["actions"] == []
    assert current["receipts"][0]["terms"] == signed["terms"]
    (case,) = request_as("Tatyana", "GET", queue).json()["items"]
    assert case["id"] == moved["case_id"] and case["epar"] == "SYNTHETIC-7"
    case_path = f"hiring/hr/changes/{case['id']}/actions"

    def case_action(actor: str, action: str, **fields: str) -> httpx.Response:
        return request_as(
            actor,
            "POST",
            case_path,
            json={
                "action": action,
                "command_key": str(uuid4()),
                "revision": case["case_revision"],
                **fields,
            },
        )

    assert case_action("Cece", "Claim").status_code == 403
    assert case_action("Tatyana", "Acknowledge course change").status_code == 403
    assert case_action("Tatyana", "Claim").status_code == 200
    assert request_as("Tatyana", "GET", counts).json() == {
        "appointments": 1,
        "payroll_changes": 1,
    }
    assert case_action("Ashleigh", "Claim").status_code == 409
    assert case_action("Ashleigh", "Acknowledge course change").status_code == 403
    assert case_action("Tatyana", "Mark as Processed").status_code == 409
    assert (
        case_action("Ashleigh", "Take over", evidence="Covering payroll").status_code
        == 200
    )
    assert case_action("Tatyana", "Acknowledge course change").status_code == 403
    assert case_action("Ashleigh", "Acknowledge course change").status_code == 200
    assert request_as("Tatyana", "GET", counts).json() == {
        "appointments": 1,
        "payroll_changes": 0,
    }
    assert request_as("Tatyana", "GET", queue).json()["items"] == []
    (resolved,) = request_as("Cece", "GET", queue + "&status=Resolved").json()["items"]
    assert resolved["owner"] == "Ashleigh Payroll" and resolved["resolved_at"]
    trail = request_as("Cece", "GET", assignment + "/history").json()["events"]
    assert [event["action"] for event in trail[-4:]] == [
        "Reassign Course",
        "Claim",
        "Take over",
        "Acknowledge course change",
    ]


def test_automatic_assignment_only_allows_coordinators_and_runs_current_selections(
    request_as: RequestAs,
) -> None:
    path = "hiring/admin/27S/automatic-assignment"
    cmd = {"command_key": str(uuid4())}
    for actor in ("Tatyana", "Reese", "Ina", "Maya"):
        for method in ("GET", "POST"):
            response = request_as(
                actor, method, path, json=cmd if method == "POST" else None
            )
            assert (
                response.status_code == 403
                and response.headers["X-CSXL-Permission-Denied"] == "true"
            )
    for method in ("GET", "POST"):
        assert (
            request_as(
                "Cece",
                method,
                path.replace("27S", "26F"),
                json=cmd if method == "POST" else None,
            ).status_code
            == 409
        )
    # The route fixture has only graduate levels. Give the preferred undergraduate a usable default.
    level = request_as(
        "Cece",
        "POST",
        "hiring/level",
        json={
            "title": "10h UTA",
            "salary": 2000,
            "load": 1,
            "classification": "UG",
            "is_active": True,
        },
    )
    assert level.status_code == 200, level.text
    preview = request_as("Cece", "GET", path)
    assert preview.status_code == 200
    assert [(d["student"], d["course"]) for d in preview.json()["drafts"]] == [
        ("Reese Reader", "COMP 590")
    ]
    manual = request_as(
        "Montek",
        "POST",
        "hiring/assignment",
        json={
            **cmd,
            "term_id": "27S",
            "course_site_id": 1,
            "user_id": 10,
            "level_id": level.json()["id"],
        },
    )
    assert manual.status_code == 200
    assert request_as("Cece", "POST", path, json=cmd).json() == {"drafts": []}
    assert request_as("Reese", "GET", "hiring/offers/mine").json() == []


def test_bulk_release_requires_hiring_administration_and_opens_a_student_offer(
    request_as: RequestAs,
) -> None:
    draft = request_as(
        "Cece",
        "POST",
        "hiring/assignment",
        json={
            "command_key": str(uuid4()),
            "term_id": "27S",
            "course_site_id": 1,
            "user_id": 7,
            "level_id": 1,
        },
    )
    assert draft.status_code == 200
    path = "hiring/admin/27S/release-drafts"
    preview = request_as("Cece", "GET", path).json()
    assert preview["count"] == 1
    cmd = {
        "command_key": str(uuid4()),
        "draft_signature": preview["draft_signature"],
        "deadline": DEADLINE,
    }
    for actor in ("Tatyana", "Reese", "Ina", "Maya"):
        response = request_as(actor, "POST", path, json=cmd)
        assert (
            response.status_code == 403
            and response.headers["X-CSXL-Permission-Denied"] == "true"
        )
    assert (
        request_as("Cece", "GET", "hiring/admin/26F/release-drafts").status_code == 409
    )
    assert (
        request_as(
            "Cece", "POST", "hiring/admin/26F/release-drafts", json=cmd
        ).status_code
        == 409
    )
    result = request_as("Cece", "POST", path, json=cmd)
    assert result.status_code == 200 and result.json() == {"released_count": 1}
    assert request_as("Cece", "POST", path, json=cmd).json() == result.json()
    student = request_as("Maya", "GET", "hiring/offers/mine").json()[0]
    assert student["id"] == draft.json()["id"] and student["status"] == "Offer Open"


def test_legacy_instructor_export_matches_released_roster(
    request_as: RequestAs, session: Session
) -> None:
    response = request_as("Ina", "GET", "hiring/assignments/20")
    assert response.status_code == 200
    row = response.json()["items"][0]
    assert row["i9"] and set(row).isdisjoint({"notes", "epar", "position_number"})

    def exported() -> list[dict[str, str]]:
        response = request_as("Ina", "GET", "hiring/assignments/20/csv")
        assert response.status_code == 200
        return list(csv.DictReader(response.text.splitlines()))

    assert [entry["first_name"] for entry in exported()] == ["Maya"]
    session.get_one(
        HiringAssignmentEntity, row["id"]
    ).status = HiringAssignmentStatus.COMMIT
    session.commit()
    assert request_as("Ina", "GET", "hiring/assignments/20").json()["items"] == []
    assert exported() == []


def test_term_workflow_default_deadline_and_permissions(
    request_as: RequestAs, session: Session
) -> None:
    session.add(PermissionEntity(user_id=2, action="academics.term.*", resource="*"))
    session.commit()
    path = "academics/term"
    payload = {
        "id": "27F",
        "name": "Fall 2027",
        "start": "2027-08-15",
        "end": "2027-12-20",
    }
    assert request_as("Cece", "POST", path, json=payload).status_code == 403
    created = request_as("Montek", "POST", path, json=payload)
    assert created.status_code == 200, created.text
    assert (
        created.json()["hiring_offers_enabled"]
        and created.json()["hiring_deadline"] is None
    )
    assert request_as(None, "GET", path + "/27F").json()["hiring_offers_enabled"]
    # A hiring lead retains access to the offer deadline alone.
    settings = "hiring/admin/27F/settings"
    assert (
        request_as(
            "Maya", "PUT", settings, json={"default_deadline": DEADLINE}
        ).status_code
        == 403
    )
    assert (
        request_as(
            "Cece", "PUT", settings, json={"default_deadline": DEADLINE}
        ).status_code
        == 200
    )
    assert request_as("Cece", "PUT", path, json=payload).status_code == 403
    # An older client updating ordinary term fields preserves the deadline and mode.
    updated = request_as("Montek", "PUT", path, json=payload)
    assert updated.status_code == 200 and updated.json()["hiring_deadline"] == DEADLINE
    disabled = request_as(
        "Montek", "PUT", path, json={**payload, "hiring_offers_enabled": False}
    )
    assert disabled.status_code == 200 and not disabled.json()["hiring_offers_enabled"]
    assert disabled.json()["hiring_deadline"] is None
    assert (
        request_as("Montek", "PUT", path, json=payload).json()["hiring_offers_enabled"]
        is False
    )
    assert (
        request_as(
            "Cece", "PUT", settings, json={"default_deadline": DEADLINE}
        ).status_code
        == 409
    )
    enabled = request_as(
        "Montek",
        "PUT",
        path,
        json={**payload, "hiring_offers_enabled": True, "hiring_deadline": DEADLINE},
    )
    assert enabled.status_code == 200 and enabled.json()["hiring_deadline"] == DEADLINE
    assert (
        request_as("Cece", "PUT", settings, json={"default_deadline": None}).status_code
        == 200
    )
    legacy = request_as(None, "GET", path + "/26F").json()
    assert not legacy["hiring_offers_enabled"]
    # Its completed Fall assignment keeps that term in the historical workflow.
    assert (
        request_as(
            "Montek", "PUT", path, json={**legacy, "hiring_offers_enabled": True}
        ).status_code
        == 409
    )
    # Deleting an enabled term cannot cascade through its hiring records.
    level = request_as("Cece", "GET", "hiring/level").json()[0]["id"]
    draft = request_as(
        "Cece",
        "POST",
        "hiring/assignment",
        json={
            "command_key": str(uuid4()),
            "term_id": "27S",
            "course_site_id": 1,
            "level_id": level,
            "user_id": 7,
        },
    )
    assert draft.status_code == 200, draft.text
    assert request_as("Montek", "DELETE", path + "/27S").status_code == 409
