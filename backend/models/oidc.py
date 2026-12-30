"""CSXL's client registration and consent contract. Never expose raw Hydra objects."""

import re
from typing import Literal, Self
from urllib.parse import urlsplit
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, model_validator


class AppForm(BaseModel):
    """Only allow exact web callbacks. Keep dev and hosted app registrations separate."""

    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    name: str = Field(min_length=2, max_length=64)
    description: str = Field(min_length=5, max_length=240)
    kind: Literal["server", "browser"]
    redirect_uris: list[str] = Field(min_length=1, max_length=5)

    @model_validator(mode="after")
    def validate_callbacks(self) -> Self:
        if len(set(self.redirect_uris)) != len(self.redirect_uris):
            raise ValueError("Remove duplicate callbacks.")
        origins = set()
        for uri in self.redirect_uris:
            if len(uri) > 1024 or not re.fullmatch(
                r"https?://[a-z0-9.-]+(?::[0-9]{1,5})?/[a-zA-Z0-9._~/-]*", uri
            ):
                raise ValueError("Use a full callback URL with an exact path.")
            url = urlsplit(uri)
            host = url.hostname or ""
            if url.port == 0 or any(p in (".", "..") for p in url.path.split("/")):
                raise ValueError("Invalid port or callback path.")
            if host in ("localhost", "127.0.0.1"):
                if not url.port:
                    raise ValueError("Specify a local port.")
            elif (
                url.scheme != "https"
                or len(host) > 253
                or not re.fullmatch(
                    r"(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}", host
                )
            ):
                raise ValueError("Use HTTPS with a valid hostname.")
            origins.add((url.scheme, url.netloc))
        if len(origins) > 1:
            raise ValueError("Use one origin per application.")
        return self


class OAuthApp(AppForm):
    client_id: UUID


class Credentials(BaseModel):
    app: OAuthApp
    secret: str | None = None


class Challenge(BaseModel):
    challenge: str = Field(
        min_length=1, max_length=32768, pattern=r"^[a-zA-Z0-9._~=+-]+$"
    )


class ConsentRequest(BaseModel):
    app: OAuthApp
    owner: str
    callback: str


class ConsentDecision(Challenge):
    allow: bool
    # Bind a decision to the registration and signed-in user actually shown.
    presented: ConsentRequest
    user_id: int


class Redirect(BaseModel):
    redirect_to: str


class UserInfo(BaseModel):
    """Only these user attributes may cross the OAuth boundary."""

    sub: str
    name: str
    email: str
    pid: str
    onyen: str
    github: str | None


class Connection(BaseModel):
    client_id: UUID
    name: str


class Connections(BaseModel):
    apps: list[Connection]
    next: str | None
