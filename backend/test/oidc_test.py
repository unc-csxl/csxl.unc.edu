"""Exercise the CSXL OAuth boundary without a running issuer or test credentials."""

from unittest.mock import Mock, call
from urllib.parse import urlencode
from uuid import UUID

import pytest
import requests
from fastapi import FastAPI, HTTPException
from fastapi.testclient import TestClient

from .. import env
from ..api.authentication import registered_user
from ..api.oidc import api
from ..models import User
from ..models.oidc import AppForm
from ..models.user_details import ProfileDetails
from ..services import oidc
from ..services.exceptions import UserPermissionException

ID = UUID("aa114173-c1a1-4ee7-a047-65ebbeba9a68")
ISSUER = "https://oauth.example.com"
CALLBACK = "https://study.example.com/auth/callback"
USER = User(
    id=7,
    first_name="Pat",
    last_name="Student",
    email="pat@example.org",
    pid=12345,
    onyen="pat",
    bio="private",
    github_id=123,
)
FORM = AppForm(
    name="Study groups",
    description="Find partners",
    kind="server",
    redirect_uris=[CALLBACK],
)
CLIENT = {
    **oidc._registration(FORM, "7"),
    "client_id": str(ID),
    "client_secret": "one-time",
    "registration_access_token": "private",
}
APP = "/api/oidc/apps"
URL = f"{APP}/{ID}"
REDIRECT = {"redirect_to": ISSUER + "/oauth2/auth?resume=opaque"}
QUERY = {
    "client_id": str(ID),
    "scope": oidc.SCOPE,
    "response_type": "code",
    "code_challenge_method": "S256",
    "code_challenge": "x" * 43,
    "nonce": "nonce",
    "state": "state",
    "redirect_uri": CALLBACK,
}
REQUEST = {
    "request_url": ISSUER + "/oauth2/auth?" + urlencode(QUERY),
    "requested_scope": oidc.SCOPE.split(),
    "skip": False,
    "subject": "7",
    "client": {"client_id": str(ID)},
}
TOKEN = {
    "active": True,
    "iss": ISSUER,
    "token_use": "access_token",
    "client_id": str(ID),
    "scope": oidc.SCOPE,
    "sub": "7",
    "obfuscated_subject": "pairwise",
}


@pytest.fixture
def admin(monkeypatch: pytest.MonkeyPatch) -> Mock:
    monkeypatch.setattr(oidc, "HYDRA_ISSUER_URL", ISSUER)
    stub = Mock()
    monkeypatch.setattr(oidc, "_admin", stub)
    return stub


@pytest.fixture
def service() -> oidc.OAuthService:
    users = Mock()
    users.get_by_id.return_value = USER
    return oidc.OAuthService(users, Mock())


@pytest.fixture
def client(service: oidc.OAuthService) -> TestClient:
    app = FastAPI()
    app.include_router(api)
    app.dependency_overrides[registered_user] = lambda: USER
    app.dependency_overrides[oidc.OAuthService] = lambda: service
    return TestClient(app)


def test_opt_in(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(env, "HYDRA_ISSUER_URL", ISSUER)
    monkeypatch.setattr(env, "HYDRA_ADMIN_URL", "")
    assert env._oauth_issuer() is None
    assert (
        "oauth_issuer"
        not in ProfileDetails(pending_ta_offers=[], oauth_issuer=None).model_dump()
    )
    monkeypatch.setattr(env, "HYDRA_ADMIN_URL", "https://private.example.com")
    monkeypatch.setattr(env, "HYDRA_ADMIN_TOKEN", "")
    assert env._oauth_issuer() is None
    monkeypatch.setattr(env, "HYDRA_ADMIN_TOKEN", "t" * 32)
    monkeypatch.setattr(env, "HYDRA_ADMIN_CA", "/service-ca.crt")
    assert env._oauth_issuer() == ISSUER


@pytest.mark.parametrize(
    "uris",
    [
        [],
        ["http://study.example.com/cb"],
        ["https://study.example.com/*"],
        [CALLBACK + "#fragment"],
        [CALLBACK + "?return=x"],
        ["https://foo@study.example.org/cb"],
        [CALLBACK, CALLBACK],
        [CALLBACK, "https://elsewhere.example.org/cb"],
        ["http://localhost/cb"],
        ["https://study.example.com/../cb"],
    ],
)
def test_exact_callbacks(client: TestClient, admin: Mock, uris: list[str]) -> None:
    response = client.post(APP, json={**FORM.model_dump(), "redirect_uris": uris})
    assert response.status_code == 422
    admin.assert_not_called()


def test_private_registration(client: TestClient, admin: Mock) -> None:
    admin.side_effect = [
        {"items": []},
        CLIENT,
        {"items": [CLIENT, {**CLIENT, "owner": "9"}]},
    ]
    assert client.post(APP, json={**FORM.model_dump(), "owner": "9"}).status_code == 422
    response = client.post(APP, json=FORM.model_dump())
    assert (
        response.status_code == 201 and response.headers["cache-control"] == "no-store"
    )
    assert response.json()["secret"] == "one-time"
    assert "private" not in response.text
    payload = admin.call_args.kwargs["body"]
    assert payload["owner"] == "7" and payload["grant_types"] == ["authorization_code"]
    assert payload["scope"] == "openid csxl.profile.read"
    assert payload["subject_type"] == "pairwise"
    listing = client.get(APP)
    assert listing.json() == [response.json()["app"]]
    assert "secret" not in listing.text


def test_public_registration(client: TestClient, admin: Mock) -> None:
    browser = {**CLIENT, "token_endpoint_auth_method": "none"}
    admin.side_effect = [{"items": []}, browser, browser]
    response = client.post(APP, json={**FORM.model_dump(), "kind": "browser"})
    assert response.json()["secret"] is None
    payload = admin.call_args.kwargs["body"]
    assert payload["allowed_cors_origins"] == ["https://study.example.com"]
    assert payload["token_endpoint_auth_method"] == "none"
    assert client.post(URL + "/secret").status_code == 400


def test_change_and_replace_secret(client: TestClient, admin: Mock) -> None:
    admin.return_value = CLIENT
    assert (
        client.put(URL, json={**FORM.model_dump(), "kind": "browser"}).status_code
        == 400
    )
    assert client.put(URL, json=FORM.model_dump()).status_code == 200
    assert "client_secret" not in admin.call_args.kwargs["body"]
    reset = client.post(URL + "/secret")
    assert reset.json()["secret"] == admin.call_args.kwargs["body"]["client_secret"]
    assert reset.json()["secret"] != "one-time"
    assert client.delete(URL).status_code == 204
    assert admin.call_args_list[-2].args == ("DELETE", "/oauth2/tokens")
    assert admin.call_args.args == ("DELETE", f"/clients/{ID}")


def test_other_owner(
    client: TestClient, admin: Mock, service: oidc.OAuthService
) -> None:
    admin.return_value = {**CLIENT, "owner": "9"}
    assert client.put(URL, json=FORM.model_dump()).status_code == 403
    assert client.post(URL + "/secret").status_code == 403
    enforce = Mock(side_effect=UserPermissionException("oauth.delete", f"oauth/{ID}"))
    service.permissions = Mock(enforce=enforce)
    with pytest.raises(UserPermissionException):
        service.delete(USER, ID)
    enforce.assert_called_once_with(USER, "oauth.delete", f"oauth/{ID}")
    assert all(call.args[0] == "GET" for call in admin.call_args_list)
    enforce.side_effect = None
    assert client.delete(URL).status_code == 204


@pytest.mark.parametrize(
    "change",
    [
        {"code_challenge_method": "plain"},
        {"nonce": ""},
        {"state": ""},
        {"response_type": "token"},
        {"prompt": "none"},
        {"max_age": "0"},
    ],
)
def test_authorization_policy(
    client: TestClient, admin: Mock, change: dict[str, str]
) -> None:
    admin.return_value = {
        **REQUEST,
        "request_url": ISSUER + "/oauth2/auth?" + urlencode(QUERY | change),
    }
    assert (
        client.post("/api/oidc/login", json={"challenge": "opaque"}).status_code == 400
    )
    assert admin.call_count == 1


def test_login(client: TestClient, admin: Mock) -> None:
    admin.side_effect = [
        {**REQUEST, "requested_scope": ["offline"]},
        REQUEST,
        REDIRECT,
        REQUEST,
        {"redirect_to": "https://untrusted.example.org"},
    ]
    path = "/api/oidc/login"
    assert client.post(path, json={"challenge": "challenge"}).status_code == 400
    assert client.post(path, json={"challenge": "challenge"}).json() == REDIRECT
    assert admin.call_args.kwargs["body"] == {"subject": "7", "remember": False}
    assert client.post(path, json={"challenge": "challenge"}).status_code == 502


@pytest.mark.parametrize("allow", [True, False])
def test_consent(client: TestClient, admin: Mock, allow: bool) -> None:
    admin.side_effect = [
        {**REQUEST, "subject": "9"},
        REQUEST,
        CLIENT,
        REQUEST,
        {**CLIENT, "client_name": "Changed"},
        REQUEST,
        CLIENT,
        REDIRECT,
    ]
    inspect = "/api/oidc/consent"
    challenge = {"challenge": "opaque"}
    assert client.post(inspect, json=challenge).status_code == 403
    presented = client.post(inspect, json=challenge).json()
    assert presented["callback"] == CALLBACK and presented["owner"] == "Pat Student"
    decision = {**challenge, "allow": allow, "presented": presented, "user_id": 7}
    path = "/api/oidc/decision"
    assert client.post(path, json={**decision, "user_id": 9}).status_code == 409
    assert client.post(path, json=decision).status_code == 409
    assert client.post(path, json=decision).json() == REDIRECT
    if allow:
        assert admin.call_args.kwargs["body"] == {
            "grant_scope": ["openid", "csxl.profile.read"],
            "remember": True,
            "remember_for": 0,
        }
    else:
        assert admin.call_args.kwargs["body"] == {"error": "access_denied"}


def test_remembered_consent_and_revocation(client: TestClient, admin: Mock) -> None:
    """A prior approval resumes, revoking it restores the prompt."""
    admin.side_effect = [
        REQUEST,
        CLIENT,  # first preview
        REQUEST,
        CLIENT,
        REDIRECT,  # initial decision
        {**REQUEST, "skip": True},
        CLIENT,
        REDIRECT,  # next sign-in
        {},  # revoke
        REQUEST,
        CLIENT,  # sign-in after revocation
    ]
    path = "/api/oidc/consent"
    first = client.post(path, json={"challenge": "first"}).json()
    assert first["app"]["client_id"] == str(ID)
    assert (
        client.post(
            "/api/oidc/decision",
            json={
                "challenge": "first",
                "presented": first,
                "user_id": 7,
                "allow": True,
            },
        ).json()
        == REDIRECT
    )
    resumed = client.post(path, json={"challenge": "again"})
    assert resumed.json() == REDIRECT
    assert resumed.headers["cache-control"] == "no-store"
    assert admin.call_args == call(
        "PUT",
        "/oauth2/auth/requests/consent/accept",
        params={"consent_challenge": "again"},
        body={"grant_scope": oidc.SCOPE.split(), "remember": True, "remember_for": 0},
    )
    assert client.delete(f"/api/oidc/connections/{ID}").status_code == 204
    assert admin.call_args == call(
        "DELETE",
        "/oauth2/auth/sessions/consent",
        params={"subject": "7", "client": str(ID)},
    )
    assert client.post(path, json={"challenge": "after"}).json() == first
    assert admin.call_args.args[0] == "GET"


@pytest.mark.parametrize(
    ("change", "query", "status"),
    [
        ({"subject": "9"}, {}, 403),
        ({"requested_scope": [*oidc.SCOPE.split(), "extra"]}, {}, 400),
        ({"requested_access_token_audience": ["other"]}, {}, 400),
        ({}, {"resource": "https://other.example.org"}, 400),
        ({}, {"redirect_uri": "https://study.example.com/changed"}, 400),
        ({}, {"client_id": str(UUID(int=1))}, 400),
        ({}, {"code_challenge_method": "plain"}, 400),
        ({}, {"nonce": ""}, 400),
        ({}, {"state": ""}, 400),
        ({}, {"prompt": "none"}, 400),
    ],
)
def test_skip_never_bypasses_policy(
    client: TestClient,
    admin: Mock,
    change: dict[str, object],
    query: dict[str, str],
    status: int,
) -> None:
    record = {
        **REQUEST,
        "skip": True,
        **change,
        "request_url": ISSUER + "/oauth2/auth?" + urlencode(QUERY | query),
    }
    admin.side_effect = [record, CLIENT]
    assert (
        client.post("/api/oidc/consent", json={"challenge": "opaque"}).status_code
        == status
    )
    assert all(c.args[0] == "GET" for c in admin.call_args_list)


def test_consent_requires_hydras_explicit_skip(client: TestClient, admin: Mock) -> None:
    force = {
        **REQUEST,
        "skip": True,
        "request_url": REQUEST["request_url"] + "&prompt=consent",
    }
    for record in (
        force,
        {**REQUEST, "skip": "false"},
        {**REQUEST, "client": {**CLIENT, "skip_consent": True}},
    ):
        admin.side_effect = [record, CLIENT]
        response = client.post(
            "/api/oidc/consent", json={"challenge": "opaque", "skip": True}
        )
        assert response.json()["app"]["client_id"] == str(ID)
        assert admin.call_args.args[0] == "GET"


def test_skip_checks_registration_and_redirect(client: TestClient, admin: Mock) -> None:
    skip = {**REQUEST, "skip": True}
    admin.side_effect = [
        skip,
        {**CLIENT, "client_id": str(UUID(int=2))},
        skip,
        CLIENT,
        {"redirect_to": "https://other.example.org"},
    ]
    path = "/api/oidc/consent"
    assert client.post(path, json={"challenge": "changed"}).status_code == 400
    assert client.post(path, json={"challenge": "untrusted"}).status_code == 502


def test_projection(client: TestClient, admin: Mock) -> None:
    admin.return_value = TOKEN
    path = "/api/oidc/userinfo"
    assert client.get(path).status_code == 401
    assert client.options(path).headers["access-control-allow-origin"] == "*"
    response = client.get(path, headers={"Authorization": "Bearer opaque"})
    assert response.headers["cache-control"] == "no-store"
    assert response.json() == {
        "sub": "pairwise",
        "name": "Pat Student",
        "email": "pat@example.org",
        "pid": "000012345",
        "onyen": "pat",
        "github": None,
    }
    admin.assert_called_once_with(
        "POST", "/oauth2/introspect", form={"token": "opaque"}
    )


@pytest.mark.parametrize(
    "change",
    [
        {"active": False},
        {"token_use": "refresh_token"},
        {"scope": "openid"},
        {"iss": "https://other.example.org"},
        {"obfuscated_subject": None},
        {"client_id": ""},
    ],
)
def test_wrong_token(
    client: TestClient, admin: Mock, change: dict[str, object]
) -> None:
    admin.return_value = {**TOKEN, **change}
    assert (
        client.get(
            "/api/oidc/userinfo", headers={"Authorization": "Bearer other"}
        ).status_code
        == 401
    )


def test_connections(client: TestClient, admin: Mock) -> None:
    row = {"consent_request": {"client": CLIENT}}
    admin.side_effect = [{"items": [row, row], "next": "next"}, {}]
    path = "/api/oidc/connections"
    assert client.get(path).json() == {
        "apps": [{"client_id": str(ID), "name": FORM.name}],
        "next": "next",
    }
    assert admin.call_args.kwargs["params"]["subject"] == "7"
    assert client.delete(f"{path}/{ID}").status_code == 204
    assert admin.call_args.kwargs["params"] == {"subject": "7", "client": str(ID)}


def test_unavailable_issuer(monkeypatch: pytest.MonkeyPatch) -> None:
    request = Mock(side_effect=requests.Timeout("internal information"))
    monkeypatch.setattr(oidc.requests, "request", request)
    with pytest.raises(HTTPException) as exc:
        oidc._admin("GET", "/clients")
    assert exc.value.status_code == 503 and "internal" not in exc.value.detail
    assert request.call_args.kwargs["allow_redirects"] is False


def test_management_requires_csxl_sign_in(
    service: oidc.OAuthService, admin: Mock
) -> None:
    app = FastAPI()
    app.include_router(api)
    app.dependency_overrides[oidc.OAuthService] = lambda: service
    client = TestClient(app)
    for path in [APP, "/api/oidc/connections"]:
        assert client.get(path).status_code == 401
        assert (
            client.get(
                path, headers={"Authorization": "Bearer opaque-access-token"}
            ).status_code
            == 401
        )
    admin.assert_not_called()


def test_local_only_in_development(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(env, "HYDRA_ISSUER_URL", "http://localhost:4444")
    monkeypatch.setattr(env, "HYDRA_ADMIN_URL", "http://hydra:4445")
    monkeypatch.setattr(env, "HYDRA_ADMIN_TOKEN", "")
    monkeypatch.setenv("MODE", "development")
    assert env._oauth_issuer() == "http://localhost:4444"
    for mode in ("staging", "production"):
        monkeypatch.setenv("MODE", mode)
        assert env._oauth_issuer() is None
