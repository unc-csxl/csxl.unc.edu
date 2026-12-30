"""Profile API

This API is used to retrieve and update a user's profile."""

from fastapi import APIRouter, Depends

from ..models.user_details import DeveloperModePreference, ProfileDetails
from .authentication import authenticated_pid, registered_user
from ..services import UserService
from ..models import User, UnregisteredUser, ProfileForm

__authors__ = ["Kris Jordan"]
__copyright__ = "Copyright 2023"
__license__ = "MIT"


api = APIRouter(prefix="/api/profile")
openapi_tags = {
    "name": "Profile",
    "description": "Update and retrieve your CSXL profile as an authenticated user.",
}

PID = 0
ONYEN = 1


@api.get("", response_model=ProfileDetails | UnregisteredUser, tags=["Profile"])
def read_profile(
    pid_onyen: tuple[int, str] = Depends(authenticated_pid),
    user_svc: UserService = Depends(),
) -> ProfileDetails | UnregisteredUser:
    """Retrieve a user's profile. If the user does not exist, return a NewUser.

    To handle new users, we rely only on the authenticated_pid dependency rather than
    registered_user.
    """
    pid, onyen = pid_onyen
    user = user_svc.get_profile(pid)
    if user:
        return user
    else:
        return UnregisteredUser(pid=pid, onyen=onyen)


@api.patch("", status_code=204, tags=["Profile"])
def update_developer_mode(
    preference: DeveloperModePreference,
    subject: User = Depends(registered_user),
    user_svc: UserService = Depends(),
) -> None:
    """Save the signed-in account's Developer Mode without rewriting profile fields."""
    user_svc.set_developer_mode(subject, preference.developer_mode)


@api.put("", response_model=ProfileDetails, tags=["Profile"])
def update_profile(
    profile: ProfileForm,
    pid_onyen: tuple[int, str] = Depends(authenticated_pid),
    user_svc: UserService = Depends(),
) -> ProfileDetails:
    """Update a user's profile. If the user does not exist, create a new user.

    Since the user is authenticated, we can trust the pid and onyen. However,
    since the user may not be registered, we depend on authenticated_pid rather
    than registered_user.

    ProfileForm is used here, rather than User, for similar registration-specific
    purposes. Importantly, ProfileForm doesn't contain an ID field.
    """
    pid, onyen = pid_onyen
    user = user_svc.get(pid)
    if user is None:
        user = User(
            pid=pid,
            onyen=onyen,
            first_name=profile.first_name,
            last_name=profile.last_name,
            email=profile.email,
            pronouns=profile.pronouns,
            accepted_community_agreement=profile.accepted_community_agreement,
            bio=profile.bio,
            linkedin=profile.linkedin,
            website=profile.website,
        )
        user = user_svc.create(user, user)
    else:
        user.first_name = profile.first_name
        user.last_name = profile.last_name
        user.email = profile.email
        user.pronouns = profile.pronouns
        # Onyen is reconciled at fresh login, not from an older bearer token.
        user.accepted_community_agreement = profile.accepted_community_agreement
        user.bio = profile.bio
        user.linkedin = profile.linkedin
        user.website = profile.website
        user = user_svc.update(user, user)

    user_details = user_svc.get_profile(user.pid)
    if user_details:
        return user_details
    else:
        raise Exception("Unexpected internal server error.")
