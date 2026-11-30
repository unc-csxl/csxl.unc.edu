"""Hiring API

Hiring routes are used for hiring based on TA Applications."""

from collections.abc import Iterator
from backend.models.academics.hiring import offer_responses as schema
from backend.services.academics import hr_appointments
from backend.models.academics.hiring.offer_workflow import AppointmentFilters
from fastapi import APIRouter, Depends
from uuid import UUID
from datetime import timedelta
from backend.services.academics.offer_records import EASTERN
from . import hiring_offers as offers
from backend.models.academics.hiring.offer_workflow import NewDraft, VersionedCommand
from backend.services.academics.offer_workflow import OfferWorkflow
from backend.services.academics.offer_records import require
from backend.entities.academics import TermEntity
import io
import csv
from fastapi.responses import Response, StreamingResponse

from backend.models.pagination import Paginated, PaginationParams

from ...services.academics import HiringService

from ...models.academics.hiring.application_review import (
    ApplicationReviewCsvRow,
    DesiredLevel,
    HigherRankedSelection,
    HiringStatus,
)
from ...models.academics.hiring.hiring_assignment import *
from ...models.academics.hiring.hiring_level import *
from ...models.academics.hiring.conflict_check import ConflictCheck

from ...api.authentication import registered_user
from ...models.user import User

__authors__ = ["Ajay Gandecha"]
__copyright__ = "Copyright 2024"
__license__ = "MIT"

api = APIRouter(prefix="/api/hiring")

openapi_tags = {
    "name": "Hiring",
    "description": "View and update the hiring status for a course site.",
}


@api.get(
    "/{course_site_id}/reviews/{review_id}/higher-ranked-selections", tags=["Hiring"]
)
def higher_ranked_selections(
    course_site_id: int,
    review_id: int,
    subject: User = Depends(registered_user),
    hiring_service: HiringService = Depends(),
) -> list[HigherRankedSelection]:
    """List the courses the applicant ranked higher and their instructors."""
    return hiring_service.get_higher_ranked_selections(
        subject, course_site_id, review_id
    )


@api.patch("/{course_site_id}/reviews/{review_id}/level", tags=["Hiring"])
def set_desired_level(
    course_site_id: int,
    review_id: int,
    desired: DesiredLevel,
    subject: User = Depends(registered_user),
    hiring_service: HiringService = Depends(),
) -> DesiredLevel:
    """Set or clear the instructor’s hiring-level preference for this review."""
    level_id = hiring_service.set_desired_level(
        subject, course_site_id, review_id, desired.desired_level_id
    )
    return DesiredLevel(desired_level_id=level_id)


@api.get("/admin/{term_id}", tags=["Hiring"])
def get_hiring_admin_overview(
    term_id: str,
    subject: User = Depends(registered_user),
    hiring_service: HiringService = Depends(),
) -> HiringAdminOverview:
    """
    Returns the state of hiring to the admin.
    """
    return hiring_service.get_hiring_admin_overview(subject, term_id)


@api.put("/admin/{term_id}/finalize_commits", tags=["Hiring"])
def finalize_commits_for_term(
    term_id: str,
    subject: User = Depends(registered_user),
    hiring_service: HiringService = Depends(),
) -> HiringAssignmentBulkUpdateResult:
    """Moves all Commit hiring assignments for a term to Final."""
    return hiring_service.finalize_committed_assignments_for_term(subject, term_id)


@api.get("/admin/course/{course_site_id}", tags=["Hiring"])
def get_hiring_admin_course_overview(
    course_site_id: int,
    subject: User = Depends(registered_user),
    hiring_service: HiringService = Depends(),
) -> HiringAdminCourseOverview:
    """
    Returns the state of hiring to the admin.
    """
    return hiring_service.get_hiring_admin_course_overview(subject, course_site_id)


@api.post("/assignment", tags=["Hiring"])
def create_hiring_assignment(
    assignment: NewDraft | HiringAssignmentDraft,
    subject: User = Depends(registered_user),
    hiring_service: HiringService = Depends(),
    flow: OfferWorkflow = Depends(),
) -> schema.CommandResult | HiringAssignmentOverview:
    """
    Creates a new assignment
    """
    if isinstance(assignment, NewDraft):
        return flow.create(subject, assignment)
    return hiring_service.create_hiring_assignment(subject, assignment)


@api.put("/assignment", tags=["Hiring"])
def update_hiring_assignment(
    assignment: HiringAssignmentDraft,
    subject: User = Depends(registered_user),
    hiring_service: HiringService = Depends(),
) -> HiringAssignmentOverview:
    """
    Updates an assignment
    """
    return hiring_service.update_hiring_assignment(subject, assignment)


@api.delete("/assignment/{assignment_id}", tags=["Hiring"])
def delete_hiring_assignment(
    assignment_id: int,
    subject: User = Depends(registered_user),
    hiring_service: HiringService = Depends(),
    revision: int | None = None,
    command_key: UUID | None = None,
    flow: OfferWorkflow = Depends(),
) -> schema.CommandResult | HiringAssignmentOverview:
    """
    Deletes an assignment
    """
    if revision is not None and command_key is not None:
        return flow.edit_draft(
            subject,
            assignment_id,
            VersionedCommand(revision=revision, command_key=command_key),
            delete=True,
        )
    return hiring_service.delete_hiring_assignment(subject, assignment_id)


@api.get("/level", tags=["Hiring"])
def get_hiring_levels(
    subject: User = Depends(registered_user),
    hiring_service: HiringService = Depends(),
) -> list[HiringLevel]:
    """
    Get all hiring levels
    """
    return hiring_service.get_hiring_levels(subject)


@api.post("/level", tags=["Hiring"])
def create_hiring_level(
    level: HiringLevel,
    subject: User = Depends(registered_user),
    hiring_service: HiringService = Depends(),
) -> HiringLevel:
    """
    Creates a new level
    """
    return hiring_service.create_hiring_level(subject, level)


@api.put("/level", tags=["Hiring"])
def update_hiring_level(
    level: HiringLevel,
    subject: User = Depends(registered_user),
    hiring_service: HiringService = Depends(),
) -> HiringLevel:
    """
    Updates a level
    """
    return hiring_service.update_hiring_level(subject, level)


@api.post("/create_sites", tags=["Hiring"])
def create_missing_course_sites_for_term(
    term_id: str,
    subject: User = Depends(registered_user),
    hiring_service: HiringService = Depends(),
) -> bool:
    """
    Creates missing course sites for the term
    """
    return hiring_service.create_missing_course_sites_for_term(subject, term_id)


@api.get("/{course_site_id}", tags=["Hiring"])
def get_status(
    course_site_id: int,
    subject: User = Depends(registered_user),
    hiring_service: HiringService = Depends(),
) -> HiringStatus:
    """
    Retrieves the hiring status for TA Applications.
    """
    return hiring_service.get_status(subject, course_site_id)


@api.put("/{course_site_id}", tags=["Hiring"])
def update_status(
    course_site_id: int,
    hiring_status: HiringStatus,
    subject: User = Depends(registered_user),
    hiring_service: HiringService = Depends(),
) -> HiringStatus:
    """
    Updates the hiring status for TA Applications.
    """
    return hiring_service.update_status(subject, course_site_id, hiring_status)


@api.get("/hr/appointment-filters/{term_id}")
def appointment_filters(
    term_id: str,
    subject: User = Depends(registered_user),
    flow: OfferWorkflow = Depends(),
) -> schema.AppointmentFilterOptions:
    """List the course and instructor choices available for the appointment queue."""
    return hr_appointments.filter_options(flow, subject, term_id)


@api.get("/summary/{term_id}", tags=["Hiring"])
def get_hiring_summary_overview(
    term_id: str,
    page: int = 0,
    page_size: int = 100,
    order_by: str = "",
    filter: str = "",
    status: str = "",
    filters: AppointmentFilters = Depends(),
    flow: OfferWorkflow = Depends(),
    subject: User = Depends(registered_user),
    hiring_service: HiringService = Depends(),
) -> schema.AppointmentPage | Paginated[HiringAssignmentSummaryOverview]:
    """
    Returns the state of hiring as a summary.
    """
    pagination_params = PaginationParams(
        page=page, page_size=page_size, order_by=order_by, filter=filter
    )
    term = flow.db.get(TermEntity, term_id)
    if term is not None and term.hiring_offers_enabled:
        if filters.scope is not None:
            return hr_appointments.appointment_page(
                flow,
                subject,
                term_id,
                schema.AppointmentQuery(
                    **filters.model_dump(), status=status, filter=filter
                ),
                page,
                page_size,
            )
        rows = offers.staff_rows(flow, subject, term_id, status, filter)
        return {
            **offers.page(rows, pagination_params),
            "can_manage_hr": flow.permissions.check(subject, "hiring.onboarding", "*"),
        }
    return hiring_service.get_hiring_summary_overview(
        subject, term_id, pagination_params
    )


@api.get("/summary/{term_id}/csv", tags=["Hiring"])
def get_hiring_summary_csv(
    term_id: str,
    filter: str = "",
    status: str = "",
    filters: AppointmentFilters = Depends(),
    flow: OfferWorkflow = Depends(),
    subject: User = Depends(registered_user),
    hiring_service: HiringService = Depends(),
) -> Response:
    """
    Returns the state of hiring as a summary.
    """
    term = flow.db.get(TermEntity, term_id)
    if term is not None and term.hiring_offers_enabled:
        if filters.scope is not None:
            rows = hr_appointments.appointment_page(
                flow,
                subject,
                term_id,
                schema.AppointmentQuery(
                    **filters.model_dump(), status=status, filter=filter
                ),
            )["items"]
        else:
            rows = offers.staff_rows(flow, subject, term_id, status, filter)
        return offers.csv_download(
            [
                "student",
                "pid",
                "email",
                "course",
                "level",
                "status",
                "i9",
                "position_number",
                "epar",
                "instructors",
                "cleared_to_start",
                *(
                    ["i9_stage", "first_work_on", "section2_due_on"]
                    if flow.permissions.check(subject, "hiring.onboarding", "*")
                    else []
                ),
                "notes",
                "ends_on",
            ],
            [
                {
                    **r,
                    **r["terms"],
                    "instructors": ", ".join(
                        i["name"] for i in r["terms"]["instructors"]
                    ),
                }
                for r in rows
            ],
        )
    # Get the data
    data = hiring_service.get_hiring_summary_for_csv(subject, term_id)
    stream = io.StringIO()
    wr = csv.DictWriter(stream, fieldnames=HiringAssignmentCsvRow.model_fields)
    wr.writeheader()
    wr.writerows(row.model_dump() for row in data)
    # Create HTTP response of type `text/csv`
    response = StreamingResponse(iter([stream.getvalue()]), media_type="text/csv")
    response.headers["Content-Disposition"] = "attachment; filename=export.csv"
    # Return the response
    return response


@api.get("/{course_site_id}/csv", tags=["Hiring"])
def get_applicants_for_site_csv(
    course_site_id: int,
    subject: User = Depends(registered_user),
    hiring_service: HiringService = Depends(),
) -> StreamingResponse:
    """
    Returns the state of hiring as a summary.
    """
    # Get the data
    data = hiring_service.get_course_site_hiring_status_csv(subject, course_site_id)
    stream = io.StringIO()
    wr = csv.DictWriter(stream, fieldnames=ApplicationReviewCsvRow.model_fields)
    wr.writeheader()
    wr.writerows(row.model_dump() for row in data)
    # Create HTTP response of type `text/csv`
    response = StreamingResponse(iter([stream.getvalue()]), media_type="text/csv")
    response.headers["Content-Disposition"] = "attachment; filename=export.csv"
    # Return the response
    return response


@api.get("/summary/{term_id}/phd_applicants", tags=["Hiring"])
def get_phd_applicants_csv(
    term_id: str,
    subject: User = Depends(registered_user),
    hiring_service: HiringService = Depends(),
) -> StreamingResponse:
    """
    Returns the state of hiring as a summary.
    """
    data = hiring_service.get_phd_applicants(subject, term_id)
    # Create IO Stream
    stream = io.StringIO()
    # Create dictionary writer to convert objects to CSV rows
    # Note: __dict__ converts the Pydantic model into a dictionary of key-value
    # pairs, enabling access of the object's keys.
    keys = [
        "id",
        "last_name",
        "first_name",
        "pid",
        "onyen",
        "email",
        "advisor",
        "program_pursued",
        "intro_video_url",
        "student_preferences",
        "instructor_preferences",
    ]
    wr = csv.DictWriter(stream, delimiter=",", fieldnames=keys)
    wr.writeheader()
    rows = []
    for d in data:
        rows.append(
            {
                "id": d.id,
                "last_name": d.applicant.last_name,
                "first_name": d.applicant.first_name,
                "pid": d.applicant.pid,
                "onyen": d.applicant.onyen,
                "email": d.applicant.email,
                "advisor": d.advisor,
                "program_pursued": d.program_pursued,
                "intro_video_url": d.intro_video_url,
                "student_preferences": ", ".join(d.student_preferences),
                "instructor_preferences": ", ".join(d.instructor_preferences),
            }
        )
    wr.writerows(rows)
    # Create HTTP response of type `text/csv`
    response = StreamingResponse(iter([stream.getvalue()]), media_type="text/csv")
    response.headers["Content-Disposition"] = (
        f"attachment; filename=phd_applicants_{term_id}.csv"
    )
    # Return the response
    return response


@api.get("/assignments/{course_site_id}", tags=["Hiring"])
def get_hiring_assignments_for_course_site(
    course_site_id: int,
    page: int = 0,
    page_size: int = 25,
    order_by: str = "",
    filter: str = "",
    status: str = "",
    flow: OfferWorkflow = Depends(),
    subject: User = Depends(registered_user),
    hiring_service: HiringService = Depends(),
) -> schema.InstructorRoster | Paginated[InstructorAssignmentOverview]:
    """Retrieves the Final hiring assignments for a course site."""
    pagination_params = PaginationParams(
        page=page, page_size=page_size, order_by=order_by, filter=filter
    )
    site = hiring_service._load_course_site(course_site_id)
    if site.term.hiring_offers_enabled:
        rows = offers.roster_rows(flow, hiring_service, subject, site, status, filter)
        return {
            **offers.page(rows, pagination_params),
            "has_open_deadline": any(
                row["status"] == HiringAssignmentStatus.SENT.value
                and row["deadline"] is not None
                for row in rows
            ),
            "has_end_date": any(row["ends_on"] is not None for row in rows),
            "workflow": True,
            "term_id": site.term_id,
            "title": site.title,
            "term_name": site.term.name,
        }
    return hiring_service.get_hiring_assignments_for_course_site(
        subject, course_site_id, pagination_params
    )


@api.get("/assignments/{course_site_id}/csv", tags=["Hiring"])
def get_assignments_csv(
    course_site_id: int,
    filter: str = "",
    status: str = "",
    flow: OfferWorkflow = Depends(),
    subject: User = Depends(registered_user),
    hiring_service: HiringService = Depends(),
) -> Response:
    """
    Returns the state of hiring as a summary.
    """
    site = hiring_service._load_course_site(course_site_id)
    if site.term.hiring_offers_enabled:
        roster = offers.roster_rows(flow, hiring_service, subject, site, status, filter)
        # Display the final inclusive minute in the same Eastern zone as the table.
        return offers.csv_download(
            ["student", "onyen", "email", "level", "status", "deadline", "ends_on"],
            (
                {
                    **row,
                    "deadline": (deadline - timedelta(minutes=1))
                    .astimezone(EASTERN)
                    .strftime("%Y-%m-%d %I:%M %p %Z")
                    if (deadline := row["deadline"])
                    else None,
                }
                for row in roster
            ),
        )
    data = hiring_service.get_assignment_summary_for_instructors_csv(
        subject, course_site_id
    )
    # Create IO Stream
    stream = io.StringIO()
    # Create dictionary writer to convert objects to CSV rows
    # Note: __dict__ converts the Pydantic model into a dictionary of key-value
    # pairs, enabling access of the object's keys.
    keys = ["first_name", "last_name", "onyen", "pid", "email", "level_title"]

    wr = csv.DictWriter(stream, delimiter=",", fieldnames=keys)
    wr.writeheader()
    rows = []
    for d in data:
        rows.append(
            {
                "first_name": d.first_name,
                "last_name": d.last_name,
                "pid": d.pid,
                "onyen": d.onyen,
                "email": d.email,
                "level_title": d.level_title,
            }
        )
    wr.writerows(rows)
    # Create HTTP response of type `text/csv`
    response = StreamingResponse(iter([stream.getvalue()]), media_type="text/csv")
    response.headers["Content-Disposition"] = (
        f"attachment; filename=hiring_assignments.csv"
    )
    # Return the response
    return response


@api.get("/conflict_check/{application_id}", tags=["Hiring"])
def conflict_check(
    application_id: int,
    subject: User = Depends(registered_user),
    hiring_service: HiringService = Depends(),
) -> ConflictCheck:
    return hiring_service.conflict_check(subject, application_id)


# New: applicants export for a term (streaming)
@api.get("/admin/{term_id}/csv", tags=["Hiring"])
def get_applicants_for_term_csv(
    term_id: str,
    subject: User = Depends(registered_user),
    hiring_service: HiringService = Depends(),
) -> StreamingResponse:
    """Stream a CSV of all applicants for a term."""
    fieldnames = [
        "type",
        "assignments",
        "first_name",
        "last_name",
        "pid",
        "email",
        "pronouns",
        "program_pursued",
        "comp_227",
        "intro_video_url",
        "prior_experience",
        "advisor",
        "preferred_sections",
        "instructor_selections",
    ]

    rows = hiring_service.iter_applicants_for_term_csv(subject, term_id)

    def row_iter() -> Iterator[str]:
        # header
        header_buf = io.StringIO()
        header_writer = csv.DictWriter(header_buf, delimiter=",", fieldnames=fieldnames)
        header_writer.writeheader()
        yield header_buf.getvalue()
        # rows
        for row in rows:
            buf = io.StringIO()
            writer = csv.DictWriter(buf, delimiter=",", fieldnames=fieldnames)
            writer.writerow(row)
            yield buf.getvalue()

    response = StreamingResponse(row_iter(), media_type="text/csv")
    response.headers["Content-Disposition"] = (
        f"attachment; filename=applicants_{term_id}.csv"
    )
    return response


@api.get("/admin/{term_id}/comp-227-matches/csv", tags=["Hiring"])
def get_comp_227_matches_for_term_csv(
    term_id: str,
    subject: User = Depends(registered_user),
    hiring_service: HiringService = Depends(),
) -> StreamingResponse:
    """Stream a CSV of matching COMP 227 applicants for a term."""
    fieldnames = [
        "student_name",
        "pid",
        "email",
        "matching_course",
        "matching_instructor",
        "comp_227_preference",
    ]

    rows = hiring_service.iter_comp_227_matches_for_term_csv(subject, term_id)

    def row_iter() -> Iterator[str]:
        header_buf = io.StringIO()
        header_writer = csv.DictWriter(header_buf, fieldnames=fieldnames)
        header_writer.writeheader()
        yield header_buf.getvalue()

        for row in rows:
            buf = io.StringIO()
            writer = csv.DictWriter(buf, fieldnames=fieldnames)
            writer.writerow(
                {
                    fieldname: offers.escape_spreadsheet_formula(row[fieldname])
                    for fieldname in fieldnames
                }
            )
            yield buf.getvalue()

    response = StreamingResponse(row_iter(), media_type="text/csv")
    response.headers["Content-Disposition"] = (
        f"attachment; filename=comp-227-matches-{term_id}.csv"
    )
    return response
