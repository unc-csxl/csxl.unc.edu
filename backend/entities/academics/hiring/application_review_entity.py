"""Definition of SQLAlchemy table-backed object mapping entity for Application Reviews."""

from sqlalchemy import Integer, String, ForeignKey, Index
from sqlalchemy.orm import Mapped, mapped_column, relationship
from typing import TYPE_CHECKING, Self
from sqlalchemy import Enum as SQLAlchemyEnum
from itertools import groupby

from ...entity_base import EntityBase
from ....models.academics.hiring.application_review import (
    ApplicationReviewStatus,
    ApplicationReview,
    ApplicationReviewOverview,
    ApplicationReviewCsvRow,
)

if TYPE_CHECKING:
    from backend.entities.application_entity import ApplicationEntity
    from backend.entities.office_hours import CourseSiteEntity

__authors__ = ["Ajay Gandecha"]
__copyright__ = "Copyright 2024"
__license__ = "MIT"


class ApplicationReviewEntity(EntityBase):
    """Serves as the database model schema defining the shape of the `ApplicationReview` table"""

    # Name for the review table in the PostgreSQL database
    __tablename__ = "academics__hiring__application_review"

    __table_args__ = (
        Index(
            "academics__hiring__application_review_course_idx",
            "course_site_id",
            "status",
            "preference",
        ),
    )

    # Properties (columns in the database table)

    # Unique ID
    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)

    # Application
    application_id: Mapped[int] = mapped_column(ForeignKey("application.id"))
    application: Mapped["ApplicationEntity"] = relationship(back_populates="reviews")
    # Application
    course_site_id: Mapped[int] = mapped_column(ForeignKey("course_site.id"))
    course_site: Mapped["CourseSiteEntity"] = relationship(
        back_populates="application_reviews"
    )

    desired_level_id: Mapped[int | None] = mapped_column(
        ForeignKey("academics__hiring__level.id")
    )

    # Status
    status: Mapped[ApplicationReviewStatus] = mapped_column(
        SQLAlchemyEnum(ApplicationReviewStatus),
        default=ApplicationReviewStatus.NOT_PROCESSED,
        nullable=False,
    )
    # Preference
    preference: Mapped[int] = mapped_column(Integer)
    # Notes
    notes: Mapped[str] = mapped_column(String)

    @classmethod
    def from_model(cls, model: ApplicationReview) -> Self:
        """
        Class method that converts an `ApplicationReview` model into a `ApplicationReviewEntity`

        Parameters:
            - model (ApplicationReview): Model to convert into an entity
        Returns:
            ApplicationReviewEntity: Entity created from model
        """
        return cls(
            id=model.id,
            application_id=model.application_id,
            course_site_id=model.course_site_id,
            status=model.status,
            preference=model.preference,
            notes=model.notes,
            desired_level_id=model.desired_level_id,
        )

    def to_overview_model(self) -> ApplicationReviewOverview:
        """
        Converts a `CourseSiteEntity` object into a `ApplicationReviewOverview` model object

        Returns:
            ApplicationReviewOverview: `ApplicationReviewOverview` object from the entity
        """
        # Use the first selected section of this site, in the student's submitted order.
        rank = next(
            (
                index
                for index, section in enumerate(self.application.preferred_sections, 1)
                if section.course_site_id == self.course_site_id
            ),
            None,
        )
        return ApplicationReviewOverview(
            id=self.id,
            application_id=self.application_id,
            course_site_id=self.course_site_id,
            status=self.status,
            preference=self.preference,
            notes=self.notes,
            desired_level_id=self.desired_level_id,
            application=self.application.to_review_overview_model(),
            applicant_id=self.application.user_id,
            applicant_course_ranking=rank,
        )

    def to_csv_row(self) -> ApplicationReviewCsvRow:
        """
        This method converts an application into an application overview.
        """
        section_preferences_models = [
            section.to_catalog_identity_model()
            for section in self.application.preferred_sections
        ]
        section_preferences = [
            section.subject_code
            + " "
            + section.course_number
            + "-"
            + section.section_number
            for section in section_preferences_models
        ]

        return ApplicationReviewCsvRow(
            applicant_name=f"{self.application.user.first_name} {self.application.user.last_name}",
            email=self.application.user.email,
            pid=str(self.application.user.pid),
            type=self.application.type,
            academic_hours=self.application.academic_hours,
            extracurriculars=self.application.extracurriculars,
            expected_graduation=self.application.expected_graduation,
            program_pursued=self.application.program_pursued,
            other_programs=self.application.other_programs,
            gpa=self.application.gpa,
            comp_gpa=self.application.comp_gpa,
            comp_227=self.application.comp_227.value
            if self.application.comp_227
            else None,
            intro_video_url=self.application.intro_video_url,
            prior_experience=self.application.prior_experience,
            service_experience=self.application.service_experience,
            additional_experience=self.application.additional_experience,
            ta_experience=self.application.ta_experience,
            best_moment=self.application.best_moment,
            desired_improvement=self.application.desired_improvement,
            advisor=self.application.advisor,
            preferred_sections=", ".join(map(str, section_preferences)),
            status=self.status,
            preference=self.preference,
            notes=self.notes,
        )
