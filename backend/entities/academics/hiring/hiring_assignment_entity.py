"""Definition of SQLAlchemy table-backed object mapping entity for hiring assignments."""

from sqlalchemy import Integer, String, Float, Boolean, ForeignKey, DateTime, Index
from sqlalchemy.orm import Mapped, mapped_column, relationship
from sqlalchemy import Enum as SQLAlchemyEnum
from typing import TYPE_CHECKING, Self
from datetime import date, datetime

from backend.models.application import ReleasedHiringAssignment

from ...entity_base import EntityBase
from ....models import PublicUser
from ....models.roster_role import RosterRole
from ....models.academics.hiring.conflict_check import ConflictAssignment
from ....models.academics.hiring.hiring_assignment import (
    InstructorAssignmentOverview,
    HiringAssignmentStatus,
    HiringAssignmentOverview,
    HiringAssignmentDraft,
    HiringAssignmentSummaryOverview,
    HiringAssignmentCsvRow,
    HiringAssignmentSummaryCsvRow,
)

if TYPE_CHECKING:
    from backend.entities.academics.term_entity import TermEntity
    from backend.entities.office_hours.course_site_entity import CourseSiteEntity
    from backend.entities.user_entity import UserEntity
    from .hiring_level_entity import HiringLevelEntity
    from .offer_workflow import IssuedOfferEntity, TermI9Entity

__authors__ = ["Ajay Gandecha"]
__copyright__ = "Copyright 2024"
__license__ = "MIT"


class HiringAssignmentEntity(EntityBase):
    """Serves as the database model schema defining the shape of the hiring assignment table"""

    # Name for the review table in the PostgreSQL database
    __tablename__ = "academics__hiring__assignment"

    # Properties (columns in the database table)
    __table_args__ = (
        Index("academics__hiring_term_idx", "term_id", "hiring_level_id", unique=False),
        Index("academics__hiring_course_site_idx", "course_site_id", unique=False),
        Index("academics__hiring_user_idx", "user_id", unique=False),
        Index("hiring_assignment_user_term", "user_id", "term_id"),
        Index(
            "academics__hiring_application_review_idx",
            "application_review_id",
            unique=False,
        ),
    )

    # Unique ID
    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)

    # Term the section is in
    # NOTE: This defines a one-to-many relationship between the term and sections tables.
    term_id: Mapped[str] = mapped_column(
        ForeignKey("academics__term.id"), nullable=False
    )
    term: Mapped["TermEntity"] = relationship(back_populates="hiring_assignments")

    # Course site this assignment is for
    # NOTE: This defines a one-to-many relationship between the assignment and course site tables.
    course_site_id: Mapped[int] = mapped_column(
        ForeignKey("course_site.id"), nullable=False
    )
    course_site: Mapped["CourseSiteEntity"] = relationship(
        back_populates="hiring_assignments"
    )

    # User (the student that the assignment is for)
    # NOTE: This defines a one-to-many relationship between the user and assignments tables.
    user_id: Mapped[int] = mapped_column(ForeignKey("user.id"), nullable=False)
    user: Mapped["UserEntity"] = relationship(back_populates="hiring_assignments")
    i9_record_id: Mapped[int | None] = mapped_column(
        ForeignKey(
            "academics__hiring__term_i9.id",
            name="hiring_assignment_i9_record_fk",
            use_alter=True,
        ),
        index=True,
    )
    i9_record: Mapped["TermI9Entity | None"] = relationship(foreign_keys=[i9_record_id])

    # Optional ID for an application review.
    # NOTE: This defines a one-to-many relationship between the user and assignments tables.
    application_review_id: Mapped[int] = mapped_column(
        ForeignKey("academics__hiring__application_review.id"), nullable=True
    )

    # Hiring level for the assignment
    # NOTE: This defines a one-to-many relationship between the assignment and level tables.
    hiring_level_id: Mapped[int] = mapped_column(
        ForeignKey("academics__hiring__level.id"), nullable=False
    )
    hiring_level: Mapped["HiringLevelEntity"] = relationship(
        back_populates="hiring_assignments"
    )

    # Status (Draft, Commit, Final)
    status: Mapped[HiringAssignmentStatus] = mapped_column(
        SQLAlchemyEnum(HiringAssignmentStatus),
        nullable=False,
    )

    revision: Mapped[int] = mapped_column(default=0, server_default="0")
    offer_version: Mapped[int] = mapped_column(default=0, server_default="0")
    offers: Mapped[list["IssuedOfferEntity"]] = relationship(
        order_by="IssuedOfferEntity.version"
    )
    i9_requirement: Mapped[str | None]
    ends_on: Mapped[date | None]
    hr_started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    # Position number (listed in ConnectCarolina, used for hiring purposes)
    position_number: Mapped[str] = mapped_column(String, nullable=True)

    # Epar (used for hiring purposes)
    epar: Mapped[str] = mapped_column(String, nullable=True)

    # Whether or not the user has submitted an I9
    i9: Mapped[bool] = mapped_column(Boolean, nullable=True)

    # Additional notes left by the assigner about this assignment.
    notes: Mapped[str] = mapped_column(String, nullable=True)

    # Stores the timestamp for the creation of the assignment.
    created: Mapped[datetime] = mapped_column(DateTime, nullable=False)

    # Stores the timestamp for the last time the assignment was updated.
    modified: Mapped[datetime] = mapped_column(DateTime, nullable=False)

    @classmethod
    def from_draft_model(cls, overview: HiringAssignmentDraft) -> Self:
        return cls(
            id=overview.id,
            user_id=overview.user_id,
            term_id=overview.term_id,
            course_site_id=overview.course_site_id,
            application_review_id=overview.application_review_id,
            hiring_level_id=overview.level.id,
            status=overview.status,
            position_number=overview.position_number,
            epar=overview.epar,
            i9=overview.i9,
            notes=overview.notes,
            created=overview.created,
            modified=overview.modified,
        )

    def to_overview_model(self) -> HiringAssignmentOverview:
        return HiringAssignmentOverview(
            id=self.id,
            user=self.user.to_public_model(),
            level=self.hiring_level.to_model(),
            status=self.status,
            position_number=self.position_number,
            epar=self.epar,
            i9=self.i9,
            notes=self.notes,
        )

    def to_instructor_overview(self) -> InstructorAssignmentOverview:
        return InstructorAssignmentOverview(
            id=self.id,
            user=self.user.to_public_model(),
            level=self.hiring_level.to_model(),
            status=self.status,
            i9=self.i9,
        )

    def to_conflict_assignment(self) -> ConflictAssignment:
        sections = self.course_site.sections
        instructors: list[str] = []
        for section in sections:
            instructors += [
                staff.user.last_name
                for staff in section.staff
                if staff.member_role == RosterRole.INSTRUCTOR
            ]

        return ConflictAssignment(
            id=self.id,
            course_site_id=self.course_site_id,
            course="COMP" + self.course_site.sections[0].course.number,
            instructors=", ".join(sorted(set(instructors))),
            level=self.hiring_level.to_model(),
            status=self.status,
        )

    def to_summary_overview_model(self) -> HiringAssignmentSummaryOverview:
        return HiringAssignmentSummaryOverview(
            **self.to_conflict_assignment().model_dump(),
            application_review_id=self.application_review_id,
            user=self.user.to_model(),
            position_number=self.position_number,
            epar=self.epar,
            i9=self.i9,
            notes=self.notes,
        )

    def to_csv_row(self) -> HiringAssignmentCsvRow:
        sections = self.course_site.sections
        instructors: list[str] = []
        for section in sections:
            instructors += [
                staff.user.first_name + " " + staff.user.last_name
                for staff in section.staff
                if staff.member_role == RosterRole.INSTRUCTOR
            ]

        return HiringAssignmentCsvRow(
            first_name=self.user.first_name,
            last_name=self.user.last_name,
            onyen=self.user.onyen,
            pid=str(self.user.pid),
            email=self.user.email,
            instructors=", ".join(map(str, list(set(instructors)))),
            epar=self.epar,
            position_number=self.position_number,
            i9=self.i9,
            notes=self.notes,
            status=self.status,
            level_title=self.hiring_level.title,
            level_load=str(self.hiring_level.load),
            level_salary=str(self.hiring_level.salary),
        )

    def to_summary_csv_row(self) -> HiringAssignmentSummaryCsvRow:
        return HiringAssignmentSummaryCsvRow(
            first_name=self.user.first_name,
            last_name=self.user.last_name,
            onyen=self.user.onyen,
            pid=str(self.user.pid),
            email=self.user.email,
            level_title=self.hiring_level.title,
        )

    def to_released_hiring_assignment(self) -> ReleasedHiringAssignment:
        course = self.course_site.sections[0].course
        course_text = course.subject_code + " " + course.number
        instructors = set()
        for section in self.course_site.sections:
            for instructor in [
                member.user.to_public_model()
                for member in section.members
                if member.member_role == RosterRole.INSTRUCTOR
            ]:
                instructors.add(instructor)

        return ReleasedHiringAssignment(
            course=course_text,
            instructors=list(instructors),
            level_title=self.hiring_level.title,
        )
