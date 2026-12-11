"""Payroll instructions outlive the appointment and require a named HR disposition."""

from datetime import datetime, timedelta
from typing import Literal
from fastapi import HTTPException
from fastapi.encoders import jsonable_encoder
from pydantic import JsonValue
from sqlalchemy import select
from sqlalchemy.orm import Session, joinedload

from backend.entities import (
    HRChangeEntity as Change,
    HiringAssignmentEntity as Assignment,
    HiringLevelEntity,
    HiringEventEntity,
)
from backend.models.user import User
from backend.models.academics.hiring import offer_responses as schema
from backend.models.academics.hiring.offer_workflow import Action, CaseAction
from . import offer_records as records

from .offer_mutation import Mutation
from .offer_records import EASTERN, require


LEVEL_CHANGE = "Hiring level change"
COURSE_CHANGE = "Course reassignment"
COMPLETION_ACTIONS = {
    LEVEL_CHANGE: "Mark as Processed",
    COURSE_CHANGE: "Acknowledge course change",
}


class PayrollChanges:
    def __init__(self, session: Session) -> None:
        self.db = session

    def proposed(self, cmd: Action) -> dict[str, JsonValue]:
        """Resolve the proposed hiring level into a payroll instruction snapshot."""
        if not cmd.terms:
            return {}
        level = self.db.get(
            HiringLevelEntity,
            cmd.terms.level_id,
            with_for_update=True,
            populate_existing=True,
        )
        if (
            level is None
            or not level.is_active
            or level.catalog == "legacy"
            or level.salary < 0
        ):
            raise HTTPException(
                422, "Choose an active hiring level from the offer catalog."
            )
        return dict(
            level=level.title,
            level_id=level.id,
            load=level.load,
            compensation=f"{level.salary:.2f}",
            credit=level.course_credit,
        )

    def work_started(self, row: Assignment) -> bool:
        """Check for HR work recorded against this paid appointment, including earlier workflows."""
        if (
            row.hr_started_at
            or row.position_number
            or row.epar
            or row.notes
            or row.status == records.Status.COMPLETED
        ):
            return True
        # Payroll edits, claims and shared I-9 milestones can predate an explicit HR start.
        work = select(HiringEventEntity.id).where(
            HiringEventEntity.assignment_id == row.id,
            (
                HiringEventEntity.action.in_(
                    {
                        *records.PAID_ACTIONS,
                        "Edit onboarding",
                        "Await term I-9",
                        "Complete from term I-9",
                    }
                )
                | HiringEventEntity.request["target"].as_string().startswith("case/")
            ),
        )
        return bool(self.db.scalar(select(work.exists())))

    def appointment_change(
        self,
        row: Assignment,
        event: HiringEventEntity,
        updated: schema.OfferTerms,
        at: datetime,
        kind: Literal["Hiring level change", "Course reassignment"],
    ) -> schema.CommandDetails:
        """Open an unclaimed instruction with the terms in effect at the time of the change."""
        today = at.astimezone(EASTERN).date()
        self.db.flush()
        effective_on = max(today, row.term.start.date())
        case = Change(
            assignment_id=row.id,
            triggering_event_id=event.id,
            kind=kind,
            instruction="Update payroll"
            if kind == LEVEL_CHANGE
            else "Acknowledge course change",
            status="Open",
            revision=1,
            reported_on=today,
            effective_on=effective_on,
            claim_due_on=records.next_business_day(today),
            evidence="",
            proposed_terms=updated,
        )
        self.db.add(case)
        self.db.flush()
        event.details = {
            **event.details,
            "case_id": case.id,
            "effective_on": effective_on.isoformat(),
        }
        return {"case_id": case.id, "case_revision": case.revision}

    def report(
        self, row: Assignment, cmd: Action, mutation: Mutation, at: datetime
    ) -> schema.CommandDetails:
        """Record a resignation or a coordinator correction and its effective date."""
        today = at.astimezone(EASTERN).date()
        if not cmd.evidence:
            raise HTTPException(
                422, "Enter the notice, written release or evidence reference."
            )
        before = row.status.value
        credit = records.terms(row)["credit"]
        if cmd.action == "Report resignation":
            require(
                cmd.reported_on and cmd.reported_on <= today,
                "Enter the date the request was received.",
                422,
            )
            if cmd.last_working_on is None:
                raise HTTPException(422, "Enter the inclusive last working day.")
            if credit:
                require(
                    cmd.confirmed,
                    "Record the credit coordinator’s enrollment confirmation.",
                    422,
                )
            row.ends_on = cmd.last_working_on + timedelta(days=1)
            event = mutation.log(
                row,
                cmd.action,
                before,
                reported_on=cmd.reported_on,
                last_working_on=cmd.last_working_on,
                evidence=cmd.evidence,
                before_terms=records.terms(row),
                ends_on=row.ends_on,
            )
            if credit:
                event.details = {**event.details, "credit_confirmation": True}
                return {}
            self.db.flush()
            case = Change(
                assignment_id=row.id,
                triggering_event_id=event.id,
                kind="Resignation",
                instruction="Authorized",
                status="Open",
                revision=1,
                reported_on=cmd.reported_on,
                last_working_on=cmd.last_working_on,
                evidence=cmd.evidence,
                proposed_terms={},
                claim_due_on=records.next_business_day(today),
            )
            self.db.add(case)
            self.db.flush()
        else:
            case = (
                self.db.get(Change, cmd.case_id, with_for_update=True)
                if cmd.case_id
                else None
            )
            if (
                case is None
                or case.kind in COMPLETION_ACTIONS
                or case.assignment_id != row.id
                or case.revision != cmd.case_revision
            ):
                raise HTTPException(409, "The case instruction has changed.")
            old = self.snapshot(case)
            was_ended = row.ends_on and row.ends_on <= today
            if cmd.action == "Authorize end":
                require(
                    not row.ends_on
                    and case.kind == "Terms change"
                    and case.instruction == "Review only"
                    and cmd.confirmed
                    and cmd.effective_on,
                    "A dated written release is required to end this appointment.",
                    422,
                )
                case.instruction = "Authorized"
                case.effective_on = row.ends_on = cmd.effective_on
            elif cmd.action == "Withdraw request":
                require(
                    case.instruction == "Review only", "An authorized end is terminal."
                )
                case.instruction = "Withdrawn"
            else:
                if case.kind == "Resignation":
                    if cmd.last_working_on is None:
                        raise HTTPException(
                            422, "Supply the corrected last working day."
                        )
                    case.last_working_on = cmd.last_working_on
                    row.ends_on = cmd.last_working_on + timedelta(days=1)
                else:
                    require(
                        cmd.effective_on or cmd.terms,
                        "Supply corrected terms or an effective date.",
                        422,
                    )
                    case.effective_on = cmd.effective_on or case.effective_on
                    case.proposed_terms = self.proposed(cmd) or case.proposed_terms
                    if case.instruction == "Authorized":
                        row.ends_on = case.effective_on
            require(
                not was_ended or (row.ends_on is not None and row.ends_on <= today),
                "An ended appointment cannot be reinstated.",
            )
            case.revision += 1
            case.evidence = cmd.evidence
            case.status, case.owner_id, case.outcome, case.follow_up_on = (
                "Open",
                None,
                None,
                None,
            )
            case.claim_due_on = records.next_business_day(today)
            event = mutation.log(row, cmd.action, before, previous_instruction=old)
        event.details = {
            **event.details,
            **jsonable_encoder(self.snapshot(case)),
            "ends_on": row.ends_on.isoformat() if row.ends_on else None,
        }
        return {"case_id": case.id, "case_revision": case.revision}

    @staticmethod
    def snapshot(case: Change) -> schema.ChangeSnapshot:
        """Capture the current payroll instruction for the audit history."""
        return jsonable_encoder(
            dict(
                case_id=case.id,
                case_revision=case.revision,
                instruction=case.instruction,
                case_status=case.status,
                owner_id=case.owner_id,
                outcome=case.outcome,
                evidence=case.evidence,
                effective_on=case.effective_on,
                last_working_on=case.last_working_on,
                proposed_terms=case.proposed_terms,
                follow_up_on=case.follow_up_on,
            )
        )

    def act(
        self,
        actor: User,
        case: Change,
        cmd: CaseAction,
        mutation: Mutation,
        row: Assignment,
    ) -> schema.CommandResult:
        """Apply the HR case action to the reviewed revision and record who performed it."""
        require(
            case.revision == cmd.revision and case.status != "Resolved",
            "The case has changed. Reload it.",
        )
        previous = self.snapshot(case)
        if cmd.action not in {"Claim", "Take over"}:
            require(
                case.owner_id == actor.id and case.status == "Acknowledged",
                "Only the current HR owner can do that. Claim the case first.",
                403,
            )
        if cmd.action == "Claim":
            require(case.status == "Open", "This case has already been claimed.")
            case.owner_id, case.status = actor.id, "Acknowledged"
        elif cmd.action == "Take over":
            require(
                case.status == "Acknowledged"
                and case.owner_id != actor.id
                and cmd.evidence,
                "A takeover requires another owner's case and a reason.",
            )
            case.owner_id = actor.id
        elif cmd.action == "Set follow-up":
            require(cmd.follow_up_on, "Enter a follow-up date.", 422)
        else:
            require(
                cmd.action == COMPLETION_ACTIONS.get(case.kind, "Resolve"),
                "Choose the payroll action for this type of change.",
            )
            if cmd.action == "Mark as Processed":
                earlier = select(Change.id).where(
                    Change.assignment_id == row.id,
                    Change.kind == LEVEL_CHANGE,
                    Change.id < case.id,
                    Change.status != "Resolved",
                )
                require(
                    not self.db.scalar(select(earlier.exists())),
                    "Process the earlier hiring level change for this appointment first.",
                )
            elif cmd.action == "Resolve":
                require(
                    case.instruction != "Review only" and cmd.evidence,
                    "Record an authorized payroll outcome or explain why no action was needed.",
                )
                case.outcome = cmd.evidence
            case.status = "Resolved"
        if cmd.follow_up_on:
            case.follow_up_on = cmd.follow_up_on
        mutation.log(
            row,
            cmd.action,
            row.status.value,
            previous=previous,
            **self.snapshot(case),
            note=cmd.evidence,
        )
        return mutation.finish(row, case_id=case.id, case_revision=case.revision)

    def list(self, term: str, at: datetime) -> list[schema.PayrollChange]:
        """Read term payroll cases with their source, replacement and processing dates."""
        query = (
            select(Change, Assignment, HiringEventEntity)
            .select_from(Change)
            .join(Assignment, Assignment.id == Change.assignment_id)
            .join(HiringEventEntity, HiringEventEntity.id == Change.triggering_event_id)
            .options(joinedload(HiringEventEntity.actor), joinedload(Change.owner))
            .where(Assignment.term_id == term)
            .order_by(Change.claim_due_on, Change.id)
        )
        today = at.astimezone(EASTERN).date()
        items = []
        times = {}
        events = self.db.scalars(
            select(HiringEventEntity)
            .join(Assignment, Assignment.id == HiringEventEntity.assignment_id)
            .where(
                Assignment.term_id == term,
                HiringEventEntity.action.in_(
                    ["Claim", "Take over", "Resolve", *COMPLETION_ACTIONS.values()]
                ),
            )
            .order_by(HiringEventEntity.id)
        )
        for event in events:
            key = (event.details.get("case_id"), event.details.get("case_revision"))
            times.setdefault(key, {})[
                "resolved_at"
                if event.action in {"Resolve", *COMPLETION_ACTIONS.values()}
                else "acknowledged_at"
            ] = event.recorded_at
        for case, row, trigger in self.db.execute(query):
            dates = [case.follow_up_on, case.effective_on, case.last_working_on]
            if case.status == "Open":
                dates.append(case.claim_due_on)
            replacement = (
                self.db.get(Assignment, case.replacement_id)
                if case.replacement_id
                else None
            )
            items.append(
                {
                    **self.snapshot(case),
                    **times.get((case.id, case.revision), {}),
                    "opened_at": trigger.recorded_at,
                    "changed_by": trigger.actor.full_name() if trigger.actor else None,
                    "before_terms": trigger.details.get("before_terms", {}),
                    "user_id": row.user_id,
                    "replacement_status": records.state(replacement, at).value
                    if replacement
                    else None,
                    "replacement_decided_at": records.issued_offer(
                        replacement
                    ).decided_at
                    if replacement and replacement.offer_version
                    else None,
                    "id": case.id,
                    "assignment_id": row.id,
                    "assignment_revision": row.revision,
                    "offer_id": records.issued_offer(row).id,
                    "kind": case.kind,
                    "reported_on": case.reported_on,
                    "owner": case.owner.full_name() if case.owner else None,
                    "claim_due_on": case.claim_due_on,
                    "overdue": case.status != "Resolved"
                    and any(d and d < today for d in dates),
                    "replacement_id": case.replacement_id,
                    "terms": records.terms(row),
                    "assignment_status": records.state(row, at).value,
                    "position_number": row.position_number,
                    "epar": row.epar,
                    "hr_started_at": row.hr_started_at,
                }
            )
        return items
