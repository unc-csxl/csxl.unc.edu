"""Developer Mode is private to an account and survives ordinary profile edits."""

from collections.abc import Iterator

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from ...api import authentication, profile, user
from ...database import db_session
from .core_data import setup_insert_data_fixture
from .user_data import ambassador, user as student

PROFILE = "/api/profile"


@pytest.fixture
def client(session: Session, monkeypatch: pytest.MonkeyPatch) -> Iterator[TestClient]:
    """Use a separate database session on every request, as in production."""
    engine = session.get_bind()

    def database() -> Iterator[Session]:
        with Session(engine) as db:
            yield db

    app = FastAPI()
    app.include_router(profile.api)
    app.include_router(user.api)
    app.dependency_overrides[db_session] = database
    monkeypatch.setattr(
        authentication, "_JWT_SECRET", "local-developer-preference-test-key"
    )
    with TestClient(app) as client:
        yield client


def auth(onyen: str, pid: int) -> dict[str, str]:
    token = authentication._generate_token(onyen, pid)
    return {"Authorization": f"Bearer {token}"}


def test_account_preference(client: TestClient) -> None:
    headers = auth(student.onyen, student.pid)
    original = client.get(PROFILE, headers=headers).json()
    assert original["developer_mode"] is False
    for enabled in [True, False]:
        result = client.patch(
            PROFILE, headers=headers, json={"developer_mode": enabled}
        )
        assert result.status_code == 204
        assert client.get(PROFILE, headers=headers).json() == {
            **original,
            "developer_mode": enabled,
        }
        other = auth(ambassador.onyen, ambassador.pid)
        assert client.get(PROFILE, headers=other).json()["developer_mode"] is False
        public = client.get(f"/api/user/{student.onyen}", headers=other)
        assert public.status_code == 200 and "developer_mode" not in public.json()


def test_profile_edits_do_not_overwrite_preference(client: TestClient) -> None:
    headers = auth(student.onyen, student.pid)
    stale = client.get(PROFILE, headers=headers).json()
    client.patch(PROFILE, headers=headers, json={"developer_mode": True})
    for form in (stale, student.model_dump()):
        result = client.put(PROFILE, headers=headers, json={**form, "bio": "New bio"})
        assert result.status_code == 200
        assert result.json()["developer_mode"] is True
        assert result.json()["bio"] == "New bio"


def test_only_registered_owner_can_change_preference(client: TestClient) -> None:
    update = {"developer_mode": True}
    assert client.patch(PROFILE, json=update).status_code == 401
    unknown = auth("unregistered", 700000001)
    assert client.patch(PROFILE, headers=unknown, json=update).status_code == 401
    headers = auth(student.onyen, student.pid)
    for invalid in (
        {**update, "id": ambassador.id},
        {**update, "email": "other@example.org"},
        {"developer_mode": "true"},
        {},
    ):
        assert client.patch(PROFILE, headers=headers, json=invalid).status_code == 422
    assert client.get(PROFILE, headers=headers).json()["developer_mode"] is False
