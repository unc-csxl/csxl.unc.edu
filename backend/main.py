"""Entrypoint of backend API exposing the FastAPI `app` to be served by an application server such as uvicorn."""

from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import JSONResponse

from backend.services.coworking.reservation import ReservationException

from .env import OAUTH_ISSUER
from .api import (
    application,
    article,
    authentication,
    health,
    organizations,
    profile,
    room,
    signage,
    static_files,
    user,
    websocket,
)
from .api.academics import course, hiring, my_courses, section, section_member, term
from .api.academics import hiring_offers
from .services.academics.offer_expiry import expiry_lifespan
from .api.admin import facts as admin_facts
from .api.admin import roles as admin_roles
from .api.admin import users as admin_users
from .api.coworking import ambassador, operating_hours, reservation, status
from .api.events import events
from .api.events import exception_handlers as event_exception_handlers
from .api.office_hours import (
    office_hours as office_hours_event,
)
from .api.office_hours import (
    ticket as office_hours_ticket,
)
from .services.exceptions import (
    CourseDataScrapingException,
    CoursePermissionException,
    PERMISSION_DENIED_HEADERS,
    RecurringOfficeHourEventException,
    ResourceNotFoundException,
    UserPermissionException,
)

__authors__ = ["Kris Jordan"]
__copyright__ = "Copyright 2023"
__license__ = "MIT"

description = """
Welcome to the UNC Computer Science **Experience Labs** RESTful Application Programming Interface.
"""

# Metadata to improve the usefulness of OpenAPI Docs /docs API Explorer
app = FastAPI(
    lifespan=expiry_lifespan,
    title="UNC CS Experience Labs API",
    version="0.0.1",
    description=description,
    openapi_tags=[
        profile.openapi_tags,
        user.openapi_tags,
        organizations.openapi_tags,
        events.openapi_tags,
        section_member.openapi_tags,
        course.openapi_tags,
        room.openapi_tags,
        reservation.openapi_tags,
        application.openapi_tags,
        admin_users.openapi_tags,
        admin_roles.openapi_tags,
        health.openapi_tags,
        my_courses.openapi_tags,
        hiring.openapi_tags,
        admin_facts.openapi_tags,
        article.openapi_tags,
        signage.openapi_tags,
    ],
)

# Use GZip middleware for compressing HTML responses over the network
app.add_middleware(GZipMiddleware)

# Plugging in each of the router APIs
feature_apis = [
    status,
    reservation,
    operating_hours,
    events,
    user,
    organizations,
    ambassador,
    my_courses,
    term,
    course,
    section,
    room,
    section_member,
    profile,
    admin_users,
    admin_roles,
    application,
    authentication,
    health,
    office_hours_event,
    office_hours_ticket,
    hiring_offers,
    hiring,
    admin_facts,
    article,
    signage,
    websocket,
]

for feature_api in feature_apis:
    app.include_router(feature_api.api)

if OAUTH_ISSUER:
    from .api import oidc

    app.include_router(oidc.api)

# Static file mount used for serving Angular front-end in production, as well as static assets
app.mount("/", static_files.StaticFileMiddleware(directory=Path("./static")))


# Add application-wide exception handling middleware for commonly encountered API Exceptions
@app.exception_handler(UserPermissionException)
def user_permission_exception_handler(
    request: Request, e: UserPermissionException
) -> JSONResponse:
    return JSONResponse(
        status_code=403, content={"message": str(e)}, headers=PERMISSION_DENIED_HEADERS
    )


@app.exception_handler(CoursePermissionException)
def course_permission_exception_handler(
    request: Request, e: CoursePermissionException
) -> JSONResponse:
    return JSONResponse(status_code=403, content={"message": str(e)})


@app.exception_handler(ResourceNotFoundException)
def resource_not_found_exception_handler(
    request: Request, e: ResourceNotFoundException
) -> JSONResponse:
    return JSONResponse(status_code=404, content={"message": str(e)})


@app.exception_handler(ReservationException)
def reservation_exception_handler(
    request: Request, e: ReservationException
) -> JSONResponse:
    return JSONResponse(status_code=403, content={"message": str(e)})


@app.exception_handler(CourseDataScrapingException)
def course_data_scraping_exception(
    request: Request, e: CourseDataScrapingException
) -> JSONResponse:
    return JSONResponse(status_code=500, content={"message": str(e)})


@app.exception_handler(RecurringOfficeHourEventException)
def recurring_office_hour_event_exception(
    request: Request, e: RecurringOfficeHourEventException
) -> JSONResponse:
    return JSONResponse(status_code=500, content={"message": str(e)})


# Add feature-specific exception handling middleware
feature_exception_handlers = [
    event_exception_handlers,
    operating_hours.exception_handlers,
]

for feature_exception_handler in feature_exception_handlers:
    for exception, handler in feature_exception_handler:
        app.add_exception_handler(exception, handler)
