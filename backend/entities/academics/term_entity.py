"""Definition of SQLAlchemy table-backed object mapping entity for Terms."""

from typing import TYPE_CHECKING, Self
from sqlalchemy import CheckConstraint, DateTime, String, true
from sqlalchemy.orm import Mapped, mapped_column, relationship
from ..entity_base import EntityBase
from datetime import datetime
from ...models.academics.term import Term
from ...models.academics.term_details import TermDetails

if TYPE_CHECKING:
    from ..application_entity import ApplicationEntity
    from .hiring.hiring_assignment_entity import HiringAssignmentEntity
    from .section_entity import SectionEntity
    from ..office_hours.course_site_entity import CourseSiteEntity

__authors__ = ["Ajay Gandecha"]
__copyright__ = "Copyright 2023"
__license__ = "MIT"


class TermEntity(EntityBase):
    """Serves as the database model schema defining the shape of the `Term` table"""

    # Name for the term table in the PostgreSQL database
    __tablename__ = "academics__term"
    __table_args__ = (
        CheckConstraint(
            "hiring_offers_enabled OR hiring_deadline IS NULL",
            name="term_hiring_deadline_requires_offers",
        ),
    )

    # Term properties (columns in the database table)

    # Unique ID for the term
    # Format: <S|F|M|SuI|SuII<##>
    # For example, F23
    id: Mapped[str] = mapped_column(String(6), primary_key=True)

    # Name of the term (for example, "Fall 2023")
    name: Mapped[str] = mapped_column(String, default="")
    # Starting date for the term
    start: Mapped[datetime] = mapped_column(DateTime)
    # Ending date for the term
    end: Mapped[datetime] = mapped_column(DateTime)
    # Starting date for the application period
    applications_open: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    # Ending date for the application period
    applications_close: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    hiring_offers_enabled: Mapped[bool] = mapped_column(server_default=true())
    hiring_deadline: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    # NOTE: This field establishes a one-to-many relationship between the term and section tables.
    course_sections: Mapped[list["SectionEntity"]] = relationship(
        back_populates="term",
        cascade="all,delete",
        order_by="SectionEntity.course_id + SectionEntity.number",
    )

    # NOTE: This field establishes a one-to-many relationship between the term and course sites tables.
    course_sites: Mapped[list["CourseSiteEntity"]] = relationship(
        back_populates="term", cascade="all,delete"
    )

    # NOTE: This field establishes a one-to-many relationship between the term and applications tables.
    applications: Mapped[list["ApplicationEntity"]] = relationship(
        back_populates="term", cascade="all,delete"
    )

    # NOTE: One-to-many relationship between term and hiring assignments
    hiring_assignments: Mapped[list["HiringAssignmentEntity"]] = relationship(
        back_populates="term", cascade="all, delete"
    )

    @classmethod
    def from_model(cls, model: Term) -> Self:
        """
        Class method that converts a `Term` model into a `TermEntity`

        Parameters:
            - model (Term): Model to convert into an entity
        Returns:
            TermEntity: Entity created from model
        """
        return cls(
            id=model.id,
            name=model.name,
            hiring_offers_enabled=model.hiring_offers_enabled,
            hiring_deadline=model.hiring_deadline
            if model.hiring_offers_enabled
            else None,
            start=model.start,
            end=model.end,
            applications_open=model.applications_open,
            applications_close=model.applications_close,
        )

    def to_model(self) -> Term:
        """
        Converts a `TermEntity` object into a `Term` model object

        Returns:
            Term: `Term` object from the entity
        """
        return Term(
            id=self.id,
            name=self.name,
            hiring_offers_enabled=self.hiring_offers_enabled,
            hiring_deadline=self.hiring_deadline,
            start=self.start,
            end=self.end,
            applications_open=self.applications_open,
            applications_close=self.applications_close,
        )

    def to_details_model(self) -> TermDetails:
        """
        Converts a `TermEntity` object into a `TermDetails` model object

        Returns:
            TermDetails: `TermDetails` object from the entity
        """
        return TermDetails(
            **self.to_model().model_dump(),
            course_sections=[section.to_model() for section in self.course_sections],
        )
