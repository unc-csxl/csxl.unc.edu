"""Opt-in integration tests against the disposable issuer in .devcontainer/hydra.yml."""

from base64 import urlsafe_b64encode
from hashlib import sha256
from secrets import token_urlsafe
from unittest.mock import Mock
from urllib.parse import parse_qs, urlencode, urlsplit

import pytest
import requests
from fastapi import HTTPException

from .. import env
from ..models.oidc import ConsentRequest
from ..services import oidc
from .oidc_test import CALLBACK, FORM, USER

pytestmark = pytest.mark.skipif(
    env.OAUTH_ISSUER != "http://localhost:4444"
    or env.HYDRA_ADMIN_URL != "http://hydra:4445",
    reason="Requires the local Hydra override (see docs/oauth.md)",
)

PUBLIC = "http://hydra:4444"


def _follow(browser: requests.Session, url: str) -> dict[str, list[str]]:
    """Follow only the local issuer leg, keeping Hydra's CSRF cookies."""
    assert url.startswith("http://localhost:4444/oauth2/auth?")
    response = browser.get(
        PUBLIC + "/oauth2/auth?" + urlsplit(url).query,
        allow_redirects=False,
        timeout=5,
    )
    assert response.is_redirect
    return parse_qs(urlsplit(response.headers["Location"]).query)


@pytest.mark.parametrize("kind", ["browser", "server"])
def test_remembered_grants(kind: str) -> None:
    """Exercise real grants, scope matching and revocation across fresh browsers."""
    users = Mock()
    users.get_by_id.return_value = USER
    service = oidc.OAuthService(users, Mock())
    app = service.create(USER, FORM.model_copy(update={"kind": kind}))
    client_id = app.app.client_id
    other = USER.model_copy(update={"id": 8})

    def sign_in(
        *,
        prompt: bool,
        switch: bool = False,
        narrower: bool = False,
        force: bool = False,
    ) -> str:
        # Each run has a new login and an empty cookie jar.
        account = other if switch else USER
        assert account.id is not None
        verifier = token_urlsafe(48)
        state = token_urlsafe()
        query = {
            "client_id": str(client_id),
            "response_type": "code",
            "scope": oidc.SCOPE,
            "redirect_uri": CALLBACK,
            "state": state,
            "nonce": token_urlsafe(),
            "code_challenge_method": "S256",
            "code_challenge": urlsafe_b64encode(sha256(verifier.encode()).digest())
            .decode()
            .rstrip("="),
        }
        if force:
            query["prompt"] = "consent"
        with requests.Session() as browser:
            first = _follow(
                browser, "http://localhost:4444/oauth2/auth?" + urlencode(query)
            )
            login = service.login(account, first["login_challenge"][0])
            challenge = _follow(browser, login.redirect_to)["consent_challenge"][0]
            result = service.consent(account, challenge)
            assert isinstance(result, ConsentRequest) is prompt
            if narrower:
                # Seed an earlier, narrower grant only in the test issuer.
                redirect = oidc._admin(
                    "PUT",
                    f"{oidc.REQUESTS}/consent/accept",
                    params={"consent_challenge": challenge},
                    body={
                        "grant_scope": ["openid"],
                        "remember": True,
                        "remember_for": 0,
                    },
                )["redirect_to"]
            elif isinstance(result, ConsentRequest):
                redirect = service.decide(
                    account, challenge, result, account.id, True
                ).redirect_to
            else:
                redirect = result.redirect_to
            callback = _follow(browser, redirect)
            assert callback["state"] == [state]
            response = browser.post(
                PUBLIC + "/oauth2/token",
                data={
                    "grant_type": "authorization_code",
                    "code": callback["code"][0],
                    "code_verifier": verifier,
                    "redirect_uri": CALLBACK,
                    "client_id": str(client_id),
                },
                auth=(str(client_id), app.secret) if app.secret else None,
                timeout=5,
            )
            assert response.status_code == 200
            return response.json()["access_token"]

    try:
        first = sign_in(prompt=True)
        repeat = sign_in(prompt=False)
        assert service.userinfo(first).sub == service.userinfo(repeat).sub
        sign_in(prompt=True, switch=True)
        sign_in(prompt=True, force=True)
        assert any(c.client_id == client_id for c in service.connections(USER, "").apps)
        service.disconnect(USER, client_id)
        assert all(c.client_id != client_id for c in service.connections(USER, "").apps)
        for token in (first, repeat):
            with pytest.raises(HTTPException) as exc:
                service.userinfo(token)
            assert exc.value.status_code == 401
        sign_in(prompt=False, switch=True)
        sign_in(prompt=True, narrower=True)  # The revoked account must approve again.
        sign_in(prompt=True)  # The narrower grant cannot cover profile access.
    finally:
        service.delete(USER, client_id)
