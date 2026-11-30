"""Persistent terms, receipts and payroll instructions for an enabled hiring cycle."""

from datetime import date, datetime
from typing import TYPE_CHECKING
from pydantic import JsonValue
from sqlalchemy import DateTime, ForeignKey, Index, JSON, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship

from ...entity_base import EntityBase
from backend.models.academics.hiring.offer_responses import CommandResult, OfferTerms

if TYPE_CHECKING:
    from backend.entities.user_entity import UserEntity

ASSIGNMENT = "academics__hiring__assignment.id"
OFFER = "academics__hiring__offer.id"
EVENT = "academics__hiring__event.id"
INSTANT = DateTime(timezone=True)


class HiringCycleEntity(EntityBase):
    __tablename__ = "academics__hiring__cycle"
    term_id: Mapped[str] = mapped_column(
        ForeignKey("academics__term.id"), primary_key=True
    )
    default_deadline: Mapped[datetime | None] = mapped_column(INSTANT)


class IssuedOfferEntity(EntityBase):
    """Keep the issued terms, subsequent level changes, and the terms signed at decision."""

    __tablename__ = "academics__hiring__offer"
    __table_args__ = (
        UniqueConstraint("assignment_id", "version"),
        Index("hiring_offer_due", "deadline"),
    )
    id: Mapped[int] = mapped_column(primary_key=True)
    assignment_id: Mapped[int] = mapped_column(ForeignKey(ASSIGNMENT))
    version: Mapped[int]
    issued_by: Mapped[int] = mapped_column(ForeignKey("user.id"))
    issued_at: Mapped[datetime] = mapped_column(INSTANT)
    initial_deadline: Mapped[datetime] = mapped_column(INSTANT)
    deadline: Mapped[datetime] = mapped_column(INSTANT)
    terms: Mapped[OfferTerms] = mapped_column(JSON)
    updated_terms: Mapped[OfferTerms | None] = mapped_column(JSON(none_as_null=True))
    decision_terms: Mapped[OfferTerms | None] = mapped_column(JSON(none_as_null=True))
    decision: Mapped[str | None]
    decided_at: Mapped[datetime | None] = mapped_column(INSTANT)


class HiringEventEntity(EntityBase):
    __tablename__ = "academics__hiring__event"
    __table_args__ = (
        UniqueConstraint("actor_id", "command_key", "sequence"),
        Index("hiring_event_history", "assignment_id", "recorded_at", "id"),
    )
    id: Mapped[int] = mapped_column(primary_key=True)
    assignment_id: Mapped[int | None] = mapped_column(
        ForeignKey(ASSIGNMENT, ondelete="SET NULL")
    )
    offer_id: Mapped[int | None] = mapped_column(ForeignKey(OFFER))
    actor_id: Mapped[int | None] = mapped_column(ForeignKey("user.id"))
    actor: Mapped["UserEntity | None"] = relationship()
    action: Mapped[str]
    recorded_at: Mapped[datetime] = mapped_column(INSTANT)
    command_key: Mapped[str | None] = mapped_column(String(36))
    sequence: Mapped[int] = mapped_column(default=0)
    prior_status: Mapped[str]
    new_status: Mapped[str]
    request: Mapped[dict[str, JsonValue]] = mapped_column(JSON)
    details: Mapped[dict[str, JsonValue]] = mapped_column(JSON)
    result: Mapped[CommandResult | None] = mapped_column(JSON, nullable=True)


class TermI9Entity(EntityBase):
    __tablename__ = "academics__hiring__term_i9"
    __table_args__ = (Index("hiring_i9_student_term", "user_id", "term_id"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("user.id"))
    term_id: Mapped[str] = mapped_column(ForeignKey("academics__term.id"))
    stage: Mapped[str]
    completed_at: Mapped[datetime | None] = mapped_column(INSTANT)
    first_work_on: Mapped[date | None]
    section2_due_on: Mapped[date | None]
    recorded_at: Mapped[datetime] = mapped_column(INSTANT)
    recorded_by: Mapped[int] = mapped_column(ForeignKey("user.id"))
    source_assignment_id: Mapped[int] = mapped_column(ForeignKey(ASSIGNMENT))
    affected_ids: Mapped[list[int]] = mapped_column(JSON)


class HRChangeEntity(EntityBase):
    __tablename__ = "academics__hiring__change"
    __table_args__ = (Index("hiring_change_due", "status", "claim_due_on"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    assignment_id: Mapped[int] = mapped_column(ForeignKey(ASSIGNMENT), index=True)
    triggering_event_id: Mapped[int] = mapped_column(ForeignKey(EVENT), unique=True)
    replacement_id: Mapped[int | None] = mapped_column(ForeignKey(ASSIGNMENT))
    kind: Mapped[str]
    instruction: Mapped[str]
    status: Mapped[str]
    revision: Mapped[int]
    owner_id: Mapped[int | None] = mapped_column(ForeignKey("user.id"))
    owner: Mapped["UserEntity | None"] = relationship()
    claim_due_on: Mapped[date]
    follow_up_on: Mapped[date | None]
    effective_on: Mapped[date | None]
    last_working_on: Mapped[date | None]
    reported_on: Mapped[date]
    evidence: Mapped[str]
    proposed_terms: Mapped[dict[str, JsonValue]] = mapped_column(JSON)
    outcome: Mapped[str | None]
