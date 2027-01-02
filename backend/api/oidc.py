"""Enabled only for deployments with an explicitly configured Hydra issuer."""

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Response
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from .authentication import registered_user
from ..models import User
from ..models.oidc import (
    AppForm,
    Challenge,
    ConsentDecision,
    ConsentRequest,
    Connections,
    Credentials,
    OAuthApp,
    Redirect,
    UserInfo,
)
from ..services.oidc import OAuthService


def _no_store(response: Response) -> None:
    response.headers["Cache-Control"] = "no-store"


api = APIRouter(
    prefix="/api/oidc", tags=["Sign in with CSXL"], dependencies=[Depends(_no_store)]
)
Subject = Annotated[User, Depends(registered_user)]
Service = Annotated[OAuthService, Depends()]


@api.get("/apps")
def list_apps(subject: Subject, service: Service) -> list[OAuthApp]:
    """List my applications without credentials."""
    return service.apps(subject)


@api.post("/apps", status_code=201)
def register_app(data: AppForm, subject: Subject, service: Service) -> Credentials:
    """Create an application and issue credentials once."""
    return service.create(subject, data)


@api.put("/apps/{client_id}")
def edit_app(
    client_id: UUID, data: AppForm, subject: Subject, service: Service
) -> OAuthApp:
    """Update the app's description and callback configuration."""
    return service.update(subject, client_id, data)


@api.post("/apps/{client_id}/secret")
def reset_secret(client_id: UUID, subject: Subject, service: Service) -> Credentials:
    """Invalidate the old secret and issue a replacement."""
    return service.reset(subject, client_id)


@api.delete("/apps/{client_id}", status_code=204)
def delete_app(client_id: UUID, subject: Subject, service: Service) -> None:
    """Retire a registration and revoke its access tokens."""
    service.delete(subject, client_id)


@api.post("/login")
def login(data: Challenge, subject: Subject, service: Service) -> Redirect:
    """Resume an authorization request using the signed-in CSXL account."""
    return service.login(subject, data.challenge)


@api.post("/consent")
def consent(
    data: Challenge, subject: Subject, service: Service
) -> ConsentRequest | Redirect:
    """Show the consent prompt or continue a remembered grant."""
    return service.consent(subject, data.challenge)


@api.post("/decision")
def decide(data: ConsentDecision, subject: Subject, service: Service) -> Redirect:
    """Confirm or decline the requested permission."""
    return service.decide(
        subject, data.challenge, data.presented, data.user_id, data.allow
    )


@api.options("/userinfo", include_in_schema=False)
def preflight() -> Response:
    """Permit bearer-only cross-origin requests exclusively to UserInfo."""
    return Response(
        status_code=204,
        headers={
            "Access-Control-Allow-Origin": "*",
            "Access-Control-Allow-Headers": "Authorization",
            "Access-Control-Allow-Methods": "GET,POST",
        },
    )


@api.get("/userinfo")
@api.post("/userinfo")
def userinfo(
    response: Response,
    service: Service,
    token: Annotated[
        HTTPAuthorizationCredentials | None, Depends(HTTPBearer(auto_error=False))
    ],
) -> UserInfo:
    """Fetch only the current user's consented profile with a Hydra access token."""
    if not token:
        raise HTTPException(
            401, "Missing token.", headers={"WWW-Authenticate": "Bearer"}
        )
    response.headers["Access-Control-Allow-Origin"] = "*"
    return service.userinfo(token.credentials)


@api.get("/connections")
def list_connections(subject: Subject, service: Service, page: str = "") -> Connections:
    """List this account's connected apps."""
    return service.connections(subject, page)


@api.delete("/connections/{client_id}", status_code=204)
def disconnect(client_id: UUID, subject: Subject, service: Service) -> None:
    """Withdraw my consent for an application."""
    service.disconnect(subject, client_id)
