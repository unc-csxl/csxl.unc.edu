from pydantic import BaseModel, ConfigDict, Field, StrictBool
from backend.env import OAUTH_ISSUER
from backend.models.academics.hiring.offer_workflow import PendingTAOffer
from backend.models.academics.section import Section
from .application import Application
from .permission import Permission
from .user import User

__authors__ = ["Kris Jordan", "Ben Goulet"]
__copyright__ = "Copyright 2023"
__license__ = "MIT"


class UserDetails(User):
    """
    Pydantic model to represent a `User`, including the permissions
    a user has.

    This model is based on the `UserEntity` model, which defines the shape
    of the `Event` database in the PostgreSQL database.
    """

    permissions: list["Permission"] = []
    applications: list[Application] = []
    sections: list[Section] = []


class ProfileDetails(UserDetails):
    """Private fields included only when reading or updating one's own profile."""

    pending_ta_offers: list[PendingTAOffer]
    developer_mode: bool = False
    oauth_issuer: str | None = Field(
        default=OAUTH_ISSUER, exclude_if=lambda value: value is None
    )


class DeveloperModePreference(BaseModel):
    """A partial profile update that cannot target another account."""

    model_config = ConfigDict(extra="forbid")
    developer_mode: StrictBool
