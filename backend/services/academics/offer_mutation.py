"""Record and replay authenticated hiring commands in one database transaction."""

from typing import Unpack

from fastapi.encoders import jsonable_encoder
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from backend.entities import (
    HiringAssignmentEntity as Assignment,
    HiringEventEntity as Event,
)
from backend.models.academics.hiring import offer_responses as schema
from backend.models.academics.hiring.offer_workflow import Command
from backend.models.user import User
from . import offer_records as records


class Mutation:
    """One authenticated command, its immutable request, events and replayable result."""

    def __init__(
        self, session: Session, actor: User, target: str, command: Command
    ) -> None:
        self.session, self.actor = session, actor
        self.key = str(command.command_key)
        payload = command.model_dump(mode="json")
        for key in ("first_work_on", "section2_due_on", "course_site_id"):
            if key not in command.model_fields_set:
                payload.pop(key, None)
        if target.startswith("onboarding/"):
            payload = command.model_dump(mode="json", exclude_unset=True)
        self.request = {"target": target, **payload}
        session.execute(
            select(func.pg_advisory_xact_lock(func.hashtextextended(self.key, 0)))
        )
        previous = session.scalar(
            select(Event).where(
                Event.actor_id == actor.id,
                Event.command_key == self.key,
                Event.sequence == 0,
            )
        )
        records.require(
            previous is None or previous.request == self.request,
            "This command key was already used for different instructions.",
        )
        self.result: schema.CommandResult | None = previous.result if previous else None
        if self.result and "status" in self.result:
            self.result = {
                **self.result,
                "status": records.status_label(self.result["status"]),
            }
        self.events: list[Event] = []

    def log(
        self, row: Assignment, action: str, before: str, **details: object
    ) -> Event:
        offer = records.current_offer(row)
        event = Event(
            assignment_id=row.id,
            offer_id=offer.id if offer else None,
            actor_id=self.actor.id,
            action=action,
            recorded_at=records.now(),
            command_key=self.key,
            sequence=len(self.events),
            prior_status=before,
            new_status=row.status.value,
            request=self.request,
            details=jsonable_encoder(details),
        )
        self.session.add(event)
        self.events.append(event)
        return event

    def finish(
        self, row: Assignment, **extra: Unpack[schema.CommandDetails]
    ) -> schema.CommandResult:
        row.modified = records.now().replace(tzinfo=None)
        result = schema.CommandResult(
            id=row.id,
            revision=row.revision,
            status=records.state(row, records.now()).value,
            **extra,
        )
        result = jsonable_encoder(result)
        self.events[0].result = result
        self.session.commit()
        return result
