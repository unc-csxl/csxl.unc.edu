"""Service that manages applications for the COMP department"""

from typing import List
from fastapi import Depends
from sqlalchemy import delete, func, select
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session
from typing import Dict
from backend.entities import section_application_table
from backend.entities.application_entity import ApplicationEntity
from backend.entities.academics.hiring.hiring_assignment_entity import (
    HiringAssignmentEntity,
)
from backend.entities.academics.hiring.application_review_entity import (
    ApplicationReviewEntity,
)

from backend.entities.section_application_table import section_application_table
from backend.entities.academics.section_entity import SectionEntity
from backend.entities.academics.term_entity import TermEntity
from backend.entities.user_entity import UserEntity

from backend.models.academics.hiring.hiring_assignment import HiringAssignmentStatus
from backend.models.academics.section import Section, CatalogSectionIdentity
from backend.models.application import Application
from backend.models.user import User

from backend.services.exceptions import (
    ResourceNotFoundException,
    UserPermissionException,
)

from .permission import PermissionService

from ..database import db_session
from datetime import datetime

__authors__ = ["Ajay Gandecha", "Abdulaziz Al-Shayef", "Ben Goulet"]
__copyright__ = "Copyright 2024"
__license__ = "MIT"


class ApplicationService:
    """ApplicationService is the access layer to TA applications."""

    def __init__(
        self,
        session: Session = Depends(db_session),
        permission_svc: PermissionService = Depends(),
    ) -> None:
        """Initializes a new ApplicationService.

        Args:
            session (Session): The database session to use, typically injected by FastAPI.
        """
        self._session = session
        self._permission_svc = permission_svc

    def get_application(self, term_id: str, subject: User) -> Application | None:
        """Returns an application for a specific user during a specific term"""
        application_query = select(ApplicationEntity).where(
            ApplicationEntity.user_id == subject.id,
            ApplicationEntity.term_id == term_id,
        )
        application_entity = self._session.scalars(application_query).first()
        assignments = []
        assignments_query = (
            select(HiringAssignmentEntity)
            .where(HiringAssignmentEntity.status == HiringAssignmentStatus.FINAL)
            .where(HiringAssignmentEntity.user_id == subject.id)
            .where(HiringAssignmentEntity.term_id == term_id)
        )
        assignments_entites = self._session.scalars(assignments_query).all()
        assignments = [
            assignment.to_released_hiring_assignment()
            for assignment in assignments_entites
        ]
        return application_entity.to_model(assignments) if application_entity else None

    def create(self, subject: User, application: Application) -> Application:
        """Creates a new application"""
        # Ensure that users cannot create applications for people other than themselves.
        if subject.id != application.user_id:
            self._permission_svc.enforce(
                subject,
                "applications.create",
                "applications/*",
            )

        # Create the new application
        application_entity = ApplicationEntity.from_model(
            application.model_copy(update={"id": None})
        )
        self._session.add(application_entity)
        return self._save_with_preferences(
            application_entity, application.preferred_sections
        )

    def update(self, subject: User, application: Application) -> Application:
        """Save answers and ranked choices and record the time of this save."""
        application_entity = (
            self._session.get(ApplicationEntity, application.id, with_for_update=True)
            if application.id is not None
            else None
        )
        if application_entity is None:
            raise ResourceNotFoundException(
                "Cannot update an application that does not exist."
            )
        if subject.id != application_entity.user_id:
            self._permission_svc.enforce(
                subject, "applications.update", f"applications/{application_entity.id}"
            )

        # A save can change only the ranked choices, which live in a different table.
        application_entity.updated_at = func.statement_timestamp()
        if "academic_hours" in application.model_fields_set:
            application_entity.academic_hours = application.academic_hours
        application_entity.extracurriculars = application.extracurriculars
        application_entity.expected_graduation = application.expected_graduation
        application_entity.program_pursued = application.program_pursued
        application_entity.other_programs = application.other_programs
        application_entity.gpa = application.gpa
        application_entity.comp_gpa = application.comp_gpa
        application_entity.comp_227 = application.comp_227
        application_entity.intro_video_url = application.intro_video_url
        application_entity.prior_experience = application.prior_experience
        application_entity.service_experience = application.service_experience
        application_entity.additional_experience = application.additional_experience
        application_entity.ta_experience = application.ta_experience
        application_entity.best_moment = application.best_moment
        application_entity.desired_improvement = application.desired_improvement
        application_entity.advisor = application.advisor

        return self._save_with_preferences(
            application_entity, application.preferred_sections
        )

    def _save_with_preferences(
        self, entity: ApplicationEntity, sections: list[CatalogSectionIdentity]
    ) -> Application:
        """Commit answers and ranked sections together, keeping each section's first rank."""
        try:
            if entity.id is not None:
                self._session.execute(
                    delete(section_application_table).where(
                        section_application_table.c.application_id == entity.id
                    )
                )
            self._session.flush()
            section_ids = dict.fromkeys(section.id for section in sections)
            if section_ids:
                self._session.execute(
                    section_application_table.insert(),
                    [
                        dict(
                            application_id=entity.id,
                            section_id=section_id,
                            preference=rank,
                        )
                        for rank, section_id in enumerate(section_ids)
                    ],
                )
            self._session.expire(entity, ["preferred_sections"])
            saved = entity.to_model()
            self._session.commit()
            return saved
        except SQLAlchemyError:
            self._session.rollback()
            raise

    def delete(self, application_id: int, subject: User) -> None:
        """Deletes an application."""
        # Ensure that only admins can delete applications.
        self._permission_svc.enforce(
            subject,
            "applications.delete",
            f"applications/{application_id}",
        )

        # Find the original application
        application_query = select(ApplicationEntity).where(
            ApplicationEntity.id == application_id
        )
        application_entity = self._session.scalars(application_query).first()

        if application_entity is None:
            raise ResourceNotFoundException(
                f"Cannot update an application that does not exist."
            )

        # Delete the application and save
        self._session.delete(application_entity)
        self._session.commit()

    def eligible_sections(self) -> list[CatalogSectionIdentity]:
        """
        Returns the eligible sections for the current active application term.
        """
        term_query = select(TermEntity).where(
            TermEntity.applications_open <= datetime.now(),
            datetime.now() <= TermEntity.applications_close,
        )
        term_entities = self._session.scalars(term_query).all()
        return (
            [
                section.to_catalog_identity_model()
                for section in term_entities[0].course_sections
            ]
            if len(term_entities) > 0
            else []
        )
