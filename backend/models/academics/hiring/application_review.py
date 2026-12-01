from pydantic import BaseModel, Field
from enum import Enum

from ...application import Comp227, ApplicationUnderReview
from ...public_user import PublicUser

__authors__ = ["Ajay Gandecha"]
__copyright__ = "Copyright 2024"
__license__ = "MIT"


class ApplicationReviewStatus(Enum):
    NOT_PREFERRED = "Not Preferred"
    NOT_PROCESSED = "Not Processed"
    PREFERRED = "Preferred"


class InstructorContact(BaseModel):
    name: str
    email: str | None


class HigherRankedSelection(BaseModel):
    rank: int
    section_id: int
    course: str
    title: str
    instructors: list[InstructorContact]


class DesiredLevel(BaseModel):
    desired_level_id: int | None


class ReviewLevel(BaseModel):
    id: int
    title: str
    load: float


class ApplicationReview(BaseModel):
    """
    Pydantic model to represent an `ApplicationReview`.

    This model is based on the `ApplicationReviewEntity`.
    """

    id: int | None = None
    application_id: int
    course_site_id: int
    status: ApplicationReviewStatus = ApplicationReviewStatus.NOT_PROCESSED
    preference: int
    notes: str
    desired_level_id: int | None = None


class ApplicationReviewOverview(ApplicationReview):
    id: int | None = None
    application_id: int
    application: ApplicationUnderReview
    applicant_id: int
    status: ApplicationReviewStatus = ApplicationReviewStatus.NOT_PROCESSED
    preference: int
    notes: str
    applicant_course_ranking: int | None
    default_level_id: int | None = None
    level_options: list[ReviewLevel] = Field(default_factory=list)


class HiringStatus(BaseModel):
    can_rank: bool = True
    not_preferred: list[ApplicationReviewOverview]
    not_processed: list[ApplicationReviewOverview]
    preferred: list[ApplicationReviewOverview]


class ApplicationReviewCsvRow(BaseModel):
    """
    Model that represents the flat application data for CSV exporting.
    """

    type: str
    applicant_name: str
    email: str | None
    pid: str | None
    academic_hours: float | None
    extracurriculars: str | None
    expected_graduation: str | None
    program_pursued: str | None
    other_programs: str | None
    gpa: float | None | None
    comp_gpa: float | None
    comp_227: str | None
    intro_video_url: str | None
    prior_experience: str | None
    service_experience: str | None
    additional_experience: str | None
    ta_experience: str | None
    best_moment: str | None
    desired_improvement: str | None
    advisor: str | None
    preferred_sections: str | None
    status: ApplicationReviewStatus = ApplicationReviewStatus.NOT_PROCESSED
    preference: int
    notes: str
