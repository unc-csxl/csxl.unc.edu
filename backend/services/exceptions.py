"""
This file contains exceptions found in the service layer.

These custom exceptions can then be handled peoperly
at the API level.
"""

PERMISSION_DENIED_HEADERS = {"X-CSXL-Permission-Denied": "true"}


class ResourceNotFoundException(Exception):
    """ResourceNotFoundException is raised when a user attempts to access a resource that does not exist."""

    ...


class UserIdentityConflictException(Exception):
    """A verified login's onyen is already assigned to a different account."""


class UserPermissionException(Exception):
    """UserPermissionException is raised when a user attempts to perform an action they are not authorized to perform."""

    def __init__(self, action: str, resource: str) -> None:
        super().__init__(f"Not authorized to perform `{action}` on `{resource}`")


class CoursePermissionException(Exception):
    """CoursePermissionException is raised when a user attempts to perform an action they are not authorized to perform."""

    def __init__(self, reason: str) -> None:
        super().__init__(f"{reason}")


class EventRegistrationException(Exception):
    """EventRegistrationException is raised when a user attempts to register and cannot (i.e., when the event is full)."""

    def __init__(self, event_id: int) -> None:
        super().__init__(f"Unable to register user for the event with id: {event_id}")


class CourseDataScrapingException(Exception):
    """CourseDataScrapingException is raised when an unexpected error occurs when scraping UNC course data."""

    def __init__(self, reason: str) -> None:
        super().__init__(f"{reason}")


class RecurringOfficeHourEventException(Exception):
    """RecurringOfficeHourEventException is raised when an unexpected error occurs when managing recurring offiec hours events."""

    def __init__(self, reason: str) -> None:
        super().__init__(f"{reason}")
