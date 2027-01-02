"""Small adapter to the private Admin API of a dedicated CSXL Hydra issuer."""

import secrets
from typing import Any, Literal
from urllib.parse import parse_qs, urlsplit
from uuid import UUID

import requests
from fastapi import Depends, HTTPException

from ..env import HYDRA_ADMIN_CA, HYDRA_ADMIN_TOKEN, HYDRA_ADMIN_URL, HYDRA_ISSUER_URL
from ..models import User
from ..models.oidc import (
    AppForm,
    ConsentRequest,
    Connections,
    Connection,
    Credentials,
    OAuthApp,
    Redirect,
    UserInfo,
)
from .exceptions import ResourceNotFoundException
from .permission import PermissionService
from .user import UserService

SCOPE = "openid csxl.profile.read"
REQUESTS = "/oauth2/auth/requests"
MAX_APPS = 20


def _admin(
    method: str,
    path: str,
    *,
    params: dict[str, str] | None = None,
    body: dict[str, Any] | None = None,
    form: dict[str, str] | None = None,
) -> dict[str, Any]:
    """Keep registration tokens, error payloads and secrets on the private side."""
    try:
        result = requests.request(
            method,
            f"{HYDRA_ADMIN_URL}/admin{path}",
            params=params,
            headers={"Authorization": f"Bearer {HYDRA_ADMIN_TOKEN}"}
            if HYDRA_ADMIN_TOKEN
            else {},
            verify=HYDRA_ADMIN_CA or True,
            json=body,
            data=form,
            timeout=(3, 8),
            allow_redirects=False,
        )
        if result.status_code in (400, 404, 409, 410):
            raise HTTPException(400, "Invalid or expired OAuth request.")
        if 200 <= result.status_code < 300:
            payload = result.json() if result.content else {}
            if isinstance(payload, list):
                # Only the opaque cursor may be forwarded, never a URL returned by Hydra.
                link = result.links.get("next", {}).get("url", "")
                cursor = parse_qs(urlsplit(link).query).get("page_token", [None])[0]
                return {"items": payload, "next": cursor}
            if isinstance(payload, dict):
                return payload
    except requests.RequestException, ValueError, OSError:
        pass
    raise HTTPException(503, "The authorization service is unavailable.")


def _app(client: dict[str, Any]) -> OAuthApp:
    """Explicitly select fields even when Hydra returns other client credentials."""
    return OAuthApp(
        client_id=client["client_id"],
        name=client["client_name"],
        description=client["metadata"]["description"],
        redirect_uris=client["redirect_uris"],
        kind="browser" if client["token_endpoint_auth_method"] == "none" else "server",
    )


def _registration(data: AppForm, owner: str) -> dict[str, Any]:
    callback = urlsplit(data.redirect_uris[0])
    browser = data.kind == "browser"
    return {
        "owner": owner,
        "client_name": data.name,
        "metadata": {"description": data.description},
        "redirect_uris": data.redirect_uris,
        "allowed_cors_origins": [f"{callback.scheme}://{callback.netloc}"]
        if browser
        else [],
        "scope": SCOPE,
        "response_types": ["code"],
        "grant_types": ["authorization_code"],
        "subject_type": "pairwise",
        "token_endpoint_auth_method": "none" if browser else "client_secret_basic",
    }


def _redirect(result: dict[str, str]) -> Redirect:
    target = result["redirect_to"]
    if not target.startswith(HYDRA_ISSUER_URL + "/oauth2/auth?"):
        raise HTTPException(502, "Unexpected issuer redirect.")
    return Redirect(redirect_to=target)


def _invalid_token() -> HTTPException:
    return HTTPException(
        401, "Invalid access token.", headers={"WWW-Authenticate": "Bearer"}
    )


class OAuthService:
    """Application management and CSXL's login and consent policy."""

    def __init__(
        self, users: UserService = Depends(), permissions: PermissionService = Depends()
    ) -> None:
        self.users = users
        self.permissions = permissions

    def apps(self, subject: User) -> list[OAuthApp]:
        """List the current developer's registrations."""
        owner = str(subject.id)
        clients = _admin(
            "GET", "/clients", params={"owner": owner, "page_size": str(MAX_APPS + 1)}
        )
        return [_app(c) for c in clients["items"] if c["owner"] == owner]

    def create(self, subject: User, data: AppForm) -> Credentials:
        """Register a client. Only confidential clients receive a one-time secret."""
        if len(self.apps(subject)) >= MAX_APPS:
            raise HTTPException(400, "You have reached the application limit.")
        client = _admin("POST", "/clients", body=_registration(data, str(subject.id)))
        return Credentials(
            app=_app(client),
            secret=client["client_secret"] if data.kind == "server" else None,
        )

    def _owned(self, subject: User, client_id: UUID) -> OAuthApp:
        client = _admin("GET", f"/clients/{client_id}")
        if client["owner"] != str(subject.id):
            raise HTTPException(403, "This application belongs to another developer.")
        return _app(client)

    def update(self, subject: User, client_id: UUID, data: AppForm) -> OAuthApp:
        """Keep the original client type and owner. Omit secret to retain its hash."""
        original = self._owned(subject, client_id)
        if original.kind != data.kind:
            raise HTTPException(400, "Register a new app to change its type.")
        return _app(
            _admin(
                "PUT",
                f"/clients/{client_id}",
                body=_registration(data, str(subject.id)),
            )
        )

    def reset(self, subject: User, client_id: UUID) -> Credentials:
        """Replace the secret outright, without a grace period for the old one."""
        current = self._owned(subject, client_id)
        if current.kind != "server":
            raise HTTPException(400, "Browser apps have no secret.")
        payload = _registration(current, str(subject.id))
        payload["client_secret"] = secrets.token_urlsafe(32)
        client = _admin("PUT", f"/clients/{client_id}", body=payload)
        return Credentials(app=_app(client), secret=payload["client_secret"])

    def delete(self, subject: User, client_id: UUID) -> None:
        """Allow owners and designated administrators to retire a client."""
        client = _admin("GET", f"/clients/{client_id}")
        if client["owner"] != str(subject.id):
            self.permissions.enforce(subject, "oauth.delete", f"oauth/{client_id}")
        _admin("DELETE", "/oauth2/tokens", params={"client_id": str(client_id)})
        _admin("DELETE", f"/clients/{client_id}")

    def _request(
        self, stage: Literal["login", "consent"], challenge: str
    ) -> dict[str, Any]:
        record = _admin(
            "GET", f"{REQUESTS}/{stage}", params={stage + "_challenge": challenge}
        )
        query = parse_qs(urlsplit(record["request_url"]).query)
        if (
            set(record["requested_scope"]) != set(SCOPE.split())
            or record.get("requested_access_token_audience")
            or "audience" in query
            or "resource" in query
            or query.get("code_challenge_method") != ["S256"]
            or not query.get("code_challenge")
            or not query.get("nonce")
            or not query.get("state")
            or query.get("response_type") != ["code"]
            or "none" in query.get("prompt", [""])[0].split()
            or "max_age" in query
            or "login" in query.get("prompt", [""])[0].split()
        ):
            raise HTTPException(
                400,
                "Use the CSXL scopes, code flow, state, nonce and S256 PKCE. Silent and forced login are unavailable.",
            )
        return record

    def login(self, subject: User, challenge: str) -> Redirect:
        """Identify a registered account without creating a second sign-in session."""
        self._request("login", challenge)
        return _redirect(
            _admin(
                "PUT",
                f"{REQUESTS}/login/accept",
                params={"login_challenge": challenge},
                body={"subject": str(subject.id), "remember": False},
            )
        )

    def _validated_consent(
        self, subject: User, challenge: str
    ) -> tuple[ConsentRequest, bool]:
        """Check the same account and current registration for every consent path."""
        record = self._request("consent", challenge)
        if record["subject"] != str(subject.id):
            raise HTTPException(403, "Account changed. Restart sign-in.")
        client_id = UUID(record["client"]["client_id"])
        client = _admin("GET", f"/clients/{client_id}")
        app = _app(client)
        query = parse_qs(urlsplit(record["request_url"]).query)
        if app.client_id != client_id or query.get("client_id") != [str(client_id)]:
            raise HTTPException(400, "The application changed. Restart sign-in.")
        callbacks = query.get("redirect_uri", [])
        if len(callbacks) != 1 or callbacks[0] not in app.redirect_uris:
            raise HTTPException(400, "The callback changed. Restart sign-in.")
        owner = self.users.get_by_id(int(client["owner"]))
        preview = ConsentRequest(
            app=app,
            owner=f"{owner.first_name} {owner.last_name}",
            callback=callbacks[0],
        )
        # Only Hydra's grant for this request can skip consent. Never trust a
        # browser flag or opt student applications into client-wide skip_consent.
        force = any("consent" in prompt.split() for prompt in query.get("prompt", []))
        return preview, record.get("skip") is True and not force

    def consent(self, subject: User, challenge: str) -> ConsentRequest | Redirect:
        """Show the requested permission or continue an existing Hydra grant."""
        preview, skip = self._validated_consent(subject, challenge)
        if skip:
            return self._respond(challenge, allow=True)
        return preview

    def decide(
        self,
        subject: User,
        challenge: str,
        presented: ConsentRequest,
        user_id: int,
        allow: bool,
    ) -> Redirect:
        """Revalidate the preview before acting on an explicit decision."""
        if user_id != subject.id:
            raise HTTPException(409, "Account changed. Restart sign-in.")
        current, _ = self._validated_consent(subject, challenge)
        if presented != current:
            raise HTTPException(409, "The application changed. Restart sign-in.")
        return self._respond(challenge, allow)

    def _respond(self, challenge: str, allow: bool) -> Redirect:
        """Remember approved scopes until revoked, independently of login."""
        action = "accept" if allow else "reject"
        body = (
            {"grant_scope": SCOPE.split(), "remember": True, "remember_for": 0}
            if allow
            else {"error": "access_denied"}
        )
        return _redirect(
            _admin(
                "PUT",
                f"{REQUESTS}/consent/{action}",
                params={"consent_challenge": challenge},
                body=body,
            )
        )

    def userinfo(self, token: str) -> UserInfo:
        """Use Hydra's internal subject for lookup and its OIDC subject externally."""
        status = _admin("POST", "/oauth2/introspect", form={"token": token})
        if (
            not status.get("active")
            or status.get("token_use") != "access_token"
            or status.get("iss", "").rstrip("/") != HYDRA_ISSUER_URL
            or set(status.get("scope", "").split()) != set(SCOPE.split())
            or not status.get("obfuscated_subject")
            or not status.get("client_id")
        ):
            raise _invalid_token()
        try:
            user = self.users.get_by_id(int(status["sub"]))
        except ValueError, TypeError, KeyError, ResourceNotFoundException:
            raise _invalid_token() from None
        return UserInfo(
            sub=status["obfuscated_subject"],
            name=f"{user.first_name} {user.last_name}".strip(),
            email=user.email,
            pid=f"{user.pid:09}",
            onyen=user.onyen,
            github=user.github or None,
        )

    def connections(self, subject: User, page: str) -> Connections:
        """Show apps previously authorized by this account, deduplicating login sessions."""
        params = {"subject": str(subject.id), "page_size": "30"}
        if page:
            params["page_token"] = page
        sessions = _admin("GET", "/oauth2/auth/sessions/consent", params=params)
        apps = {}
        for row in sessions["items"]:
            client = row["consent_request"]["client"]
            apps[client["client_id"]] = Connection(
                client_id=client["client_id"], name=client["client_name"]
            )
        return Connections(apps=list(apps.values()), next=sessions["next"])

    def disconnect(self, subject: User, client_id: UUID) -> None:
        """Revoke all grants for this account and application only."""
        _admin(
            "DELETE",
            "/oauth2/auth/sessions/consent",
            params={"subject": str(subject.id), "client": str(client_id)},
        )
