"""Transactional commands for a term using individual hiring offers."""

from collections.abc import Iterable
from datetime import datetime
from hashlib import sha256
from typing import Literal
from uuid import uuid4
from fastapi import Depends, HTTPException
from pydantic import TypeAdapter
from sqlalchemy import func, select, or_
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, selectinload

from backend.database import db_session
from backend.entities import (
    UserEntity,
    HiringAssignmentEntity as Assignment,
    HiringLevelEntity as Level,
    ApplicationReviewEntity,
    IssuedOfferEntity as Offer,
    HiringEventEntity as Event,
    TermI9Entity,
    HRChangeEntity as Change,
)
from backend.entities.office_hours import CourseSiteEntity
from backend.entities.academics import SectionEntity, SectionMemberEntity, TermEntity
from backend.entities.entity_base import EntityBase
from backend.models.user import User
from backend.models.academics.hiring import offer_responses as schema
from backend.models.academics.hiring.offer_workflow import (
    Action,
    Command,
    Decision,
    DraftReleasePreview,
    EditDraft,
    NewDraft,
    Onboarding,
    ReleaseDrafts,
    ReleasedDrafts,
    VersionedCommand,
)
from backend.services.permission import PermissionService
from . import offer_records as records
from . import automatic_assignment
from .offer_records import Status, HIRED, PAID_ACTIONS, require, current_offer
from .offer_mutation import Mutation
from .payroll_changes import COURSE_CHANGE, LEVEL_CHANGE, PayrollChanges
from .term import lock_hiring_term


_decision_result = TypeAdapter(schema.DecisionResult)


def _draft_signature(versions: Iterable[tuple[int, int]]) -> str:
    """Identify the ordered draft IDs and revisions the coordinator reviewed."""
    return sha256(
        ",".join(f"{id}:{revision}" for id, revision in versions).encode()
    ).hexdigest()


class OfferWorkflow:
    def __init__(
        self,
        session: Session = Depends(db_session),
        permission: PermissionService = Depends(),
    ) -> None:
        self.db, self.permissions = session, permission
        self.payroll = PayrollChanges(session)

    def enforce(self, actor: User, action: str) -> None:
        """Require the grant for this administrative workflow action."""
        self.permissions.enforce(actor, action, "*")

    def require_offer_term(
        self, term_id: str, *, lock: Literal["shared", "exclusive"] | None = None
    ) -> TermEntity:
        """Load a term using individual offers, optionally locking its workflow settings."""
        term = (
            lock_hiring_term(self.db, term_id, exclusive=lock == "exclusive")
            if lock is not None
            else self.db.get(TermEntity, term_id)
        )
        if term is None or not term.hiring_offers_enabled:
            raise HTTPException(409, "This term uses the legacy hiring workflow.")
        return term

    def get[T: EntityBase](self, model: type[T], key: int, lock: bool = False) -> T:
        """Load the record by primary key, optionally locking it for the command transaction."""
        item = self.db.get(model, key, with_for_update=lock, populate_existing=lock)
        if item is None:
            raise HTTPException(404, "Record not found.")
        return item

    def active_level(self, level_id: int) -> Level:
        """Resolve a currently available level in the offer catalog."""
        level = self.get(Level, level_id, True)
        require(
            level.is_active and level.catalog != "legacy",
            "Choose an active hiring level from the offer catalog.",
            422,
        )
        require(level.salary >= 0, "Semester compensation must be nonnegative.", 422)
        return level

    def student(self, draft: NewDraft) -> UserEntity:
        """Resolve a known user or provision the manual hire after verifying PID and email."""
        if draft.user_id is not None:
            return self.get(UserEntity, draft.user_id)
        person = draft.manual_hire
        if person is None:
            raise HTTPException(422, "Supply manual hire details for a new student.")
        # Serialize concurrent first provisions for the same PID, including retries.
        self.db.execute(select(func.pg_advisory_xact_lock(1977, person.pid)))
        user = self.db.scalar(
            select(UserEntity).where(UserEntity.pid == person.pid).with_for_update()
        )
        if user:
            require(
                (
                    user.first_name.casefold(),
                    user.last_name.casefold(),
                    user.email.casefold(),
                )
                == (
                    person.first_name.casefold(),
                    person.last_name.casefold(),
                    person.email.casefold(),
                ),
                "The PID already has different contact details. Verify the existing profile.",
            )
            return user
        self.db.execute(
            select(
                func.pg_advisory_xact_lock(1978, func.hashtext(person.email.lower()))
            )
        )
        require(
            not self.db.scalar(
                select(UserEntity.id).where(
                    func.lower(UserEntity.email) == person.email.lower()
                )
            ),
            "That email belongs to another PID.",
        )
        user = UserEntity(**person.model_dump(), onyen="pending-" + uuid4().hex[:24])
        self.db.add(user)
        try:
            self.db.flush()
        except IntegrityError:
            self.db.rollback()
            require(
                False,
                "The PID or email is already in use. Verify the existing profile.",
            )
        return user

    def create(self, actor: User, draft: NewDraft) -> schema.CommandResult:
        """Reserve an unissued assignment for the student, term and course in the draft."""
        self.enforce(actor, "hiring.admin")
        self.require_offer_term(draft.term_id, lock="shared")
        mutation = Mutation(self.db, actor, "create", draft)
        if mutation.result:
            return mutation.result
        site = self.get(CourseSiteEntity, draft.course_site_id)
        require(
            site.term_id == draft.term_id,
            "The course site belongs to another term.",
            422,
        )
        user = self.student(draft)
        if draft.application_review_id is not None:
            review = self.get(ApplicationReviewEntity, draft.application_review_id)
            require(
                review.course_site_id == site.id
                and review.application.user_id == user.id
                and review.application.term_id == draft.term_id,
                "The review does not match this placement.",
                422,
            )
        level = self.active_level(draft.level_id)
        row = self._reserve_draft(
            draft.term_id, site.id, user.id, level.id, draft.application_review_id
        )
        mutation.log(row, "Create Draft", "Absent")
        if draft.replacement_case_id is not None:
            change = self.get(Change, draft.replacement_case_id, True)
            original = self.get(Assignment, change.assignment_id)
            require(
                original.ends_on
                and change.instruction == "Authorized"
                and change.kind == "Terms change"
                and change.replacement_id is None
                and original.user_id == user.id
                and original.term_id == row.term_id,
                "A replacement requires a released appointment for the same student and term.",
            )
            change.replacement_id = row.id
            mutation.log(
                original,
                "Link replacement",
                original.status.value,
                case_id=change.id,
                replacement_id=row.id,
            )
        return mutation.finish(row)

    def _reserve_draft(
        self,
        term_id: str,
        site_id: int,
        user_id: int,
        level_id: int,
        review_id: int | None,
    ) -> Assignment:
        at = records.now().replace(tzinfo=None)
        row = Assignment(
            user_id=user_id,
            term_id=term_id,
            course_site_id=site_id,
            application_review_id=review_id,
            hiring_level_id=level_id,
            status=Status.DRAFT,
            revision=1,
            offer_version=0,
            offers=[],
            position_number="",
            epar="",
            i9=False,
            notes="",
            created=at,
            modified=at,
        )
        self.db.add(row)
        self.db.flush()
        return row

    def preview_automatic_assignment(
        self, actor: User, term_id: str
    ) -> schema.AutomaticAssignmentResult:
        """Show coordinators the drafts that fit the term's current preferences and coverage."""
        self.enforce(actor, "hiring.admin")
        return schema.AutomaticAssignmentResult(
            drafts=automatic_assignment.plan(self.db, self.require_offer_term(term_id))
        )

    def apply_automatic_assignment(
        self, actor: User, term_id: str, cmd: Command
    ) -> schema.AutomaticAssignmentResult:
        """Reserve the currently feasible drafts and record them together in appointment history."""
        self.enforce(actor, "hiring.admin")
        term = self.require_offer_term(term_id, lock="exclusive")
        mutation = Mutation(self.db, actor, f"automatic-assignment/{term_id}", cmd)
        if mutation.result is not None:
            assert "automatic_drafts" in mutation.result
            return schema.AutomaticAssignmentResult(
                drafts=mutation.result["automatic_drafts"]
            )
        drafts = automatic_assignment.plan(self.db, term)
        created: list[Assignment] = []
        for draft in drafts:
            row = self._reserve_draft(
                term_id,
                draft["course_site_id"],
                draft["user_id"],
                draft["level_id"],
                draft["application_review_id"],
            )
            mutation.log(
                row,
                "Create Draft",
                "Absent",
                source="Automatic Assignment",
                level_id=draft["level_id"],
            )
            created.append(row)
        if created:
            mutation.finish(created[0], automatic_drafts=drafts)
        else:
            self.db.commit()
        return schema.AutomaticAssignmentResult(drafts=drafts)

    def edit_draft(
        self, actor: User, row_id: int, cmd: VersionedCommand, delete: bool = False
    ) -> schema.CommandResult:
        """Change or delete the current draft before any offer has been issued."""
        self.enforce(actor, "hiring.admin")
        mutation = Mutation(
            self.db, actor, f"{'delete' if delete else 'edit'}/{row_id}", cmd
        )
        if mutation.result:
            return mutation.result
        row = self.get(Assignment, row_id, True)
        self.require_offer_term(row.term_id)
        require(
            row.revision == cmd.revision
            and row.status == Status.DRAFT
            and not row.offer_version,
            "Only the current unissued draft can be changed.",
        )
        row.revision += 1
        if delete:
            linked = self.db.scalar(
                select(Change).where(Change.replacement_id == row.id).with_for_update()
            )
            if linked:
                linked.replacement_id = None
            event = mutation.log(row, "Delete Draft", Status.DRAFT.value)
            event.new_status = "Absent"
            result = schema.CommandResult(
                id=row.id, status="Absent", revision=row.revision
            )
            event.result = result
            self.db.flush()
            self.db.delete(row)
            self.db.commit()
            return result
        if not isinstance(cmd, EditDraft):
            raise HTTPException(422, "Choose a hiring level for this draft.")
        row.hiring_level = self.active_level(cmd.level_id)
        mutation.log(
            row, "Edit Draft", Status.DRAFT.value, terms=records.draft_terms(row)
        )
        return mutation.finish(row)

    def expire(self, row: Assignment, at: datetime) -> bool:
        """Record expiration once an open offer reaches its deadline."""
        if row.status != Status.SENT:
            return False
        offer = records.issued_offer(row)
        if offer.deadline > at:
            return False
        row.status = Status.EXPIRED
        row.revision += 1
        self.db.add(
            Event(
                assignment_id=row.id,
                offer_id=offer.id,
                action="Expire",
                recorded_at=at,
                prior_status=Status.SENT.value,
                new_status=Status.EXPIRED.value,
                request={},
                details={"effective_at": offer.deadline.isoformat()},
            )
        )
        return True

    def expire_due(self) -> int:
        """Lock and expire one batch of due offers and return the number expired."""
        query = (
            select(Assignment)
            .join(Assignment.term)
            .where(TermEntity.hiring_offers_enabled)
            .join(
                Offer,
                (Offer.assignment_id == Assignment.id)
                & (Offer.version == Assignment.offer_version),
            )
            .where(Assignment.status == Status.SENT, Offer.deadline <= records.now())
            .order_by(Assignment.id)
            .limit(500)
            .with_for_update(of=Assignment, skip_locked=True)
        )
        rows = self.db.scalars(query).all()
        for row in rows:
            self.expire(row, records.now())
        self.db.commit()
        return len(rows)

    def lock_student_term(self, user_id: int, term_id: str) -> None:
        # Take this lock before assignment row locks for both HR and student commands.
        """Serialize acceptance and shared I-9 updates for one student in one term."""
        self.db.execute(
            select(func.pg_advisory_xact_lock(user_id, func.hashtext(term_id)))
        )

    def decision(
        self, actor: User, offer_id: int, cmd: Decision
    ) -> schema.DecisionResult:
        """Verify ownership and commit the student’s decision against the reviewed offer version."""
        owned = self.db.execute(
            select(Offer, Assignment.term_id, Assignment.user_id)
            .join(Assignment, Assignment.id == Offer.assignment_id)
            .where(Offer.id == offer_id, Assignment.user_id == actor.id)
        ).one_or_none()
        if owned is None:
            raise HTTPException(404, "Offer not found.")
        offer, term, owner_id = owned
        mutation = Mutation(self.db, actor, f"offer/{offer_id}", cmd)
        if cmd.decision == "Accept":
            # An open offer's level (and pay track) may change before this row is locked.
            self.lock_student_term(owner_id, term)
        row = self.get(Assignment, offer.assignment_id, True)
        require(row.user_id == actor.id, "Offer not found.", 404)
        self.require_offer_term(row.term_id)
        if mutation.result:
            return _decision_result.validate_python(mutation.result)
        self.db.refresh(offer)
        if offer.decision == cmd.decision:
            return schema.DecisionResult(
                id=row.id,
                offer_id=offer.id,
                decision=offer.decision,
                at=offer.decided_at,
                terms=offer.decision_terms or offer.terms,
            )
        at = records.now()
        if self.expire(row, at):
            self.db.commit()
            require(False, "The deadline has passed. Contact your assigned instructor.")
        require(
            row.revision == cmd.revision
            and row.status == Status.SENT
            and row.offer_version == offer.version,
            "This offer has changed. Review the current version.",
        )
        offer.decision_terms = records.terms(row)
        offer.decision, offer.decided_at = cmd.decision, at
        row.status = Status.ACCEPTED if cmd.decision == "Accept" else Status.DECLINED
        row.revision += 1
        mutation.log(row, cmd.decision, Status.SENT.value)
        if row.status == Status.ACCEPTED and not offer.decision_terms["credit"]:
            # A past job ending before yesterday cannot establish continuous employment.
            today = at.astimezone(records.EASTERN).date()
            fact = self.db.scalar(
                select(TermI9Entity)
                .join(Assignment, Assignment.i9_record_id == TermI9Entity.id)
                .where(
                    Assignment.user_id == actor.id,
                    Assignment.term_id == term,
                    Assignment.status.in_(HIRED),
                    or_(Assignment.ends_on.is_(None), Assignment.ends_on >= today),
                )
                .order_by(TermI9Entity.recorded_at.desc(), TermI9Entity.id.desc())
                .limit(1)
            )
            if fact:
                self.attach_i9(row, fact)
                mutation.log(
                    row,
                    "Join shared I-9",
                    Status.ACCEPTED.value,
                    source_assignment_id=fact.source_assignment_id,
                )
        result = mutation.finish(
            row,
            offer_id=offer.id,
            decision=cmd.decision,
            at=at,
            terms=offer.decision_terms,
        )
        return _decision_result.validate_python(result)

    def draft_release_preview(self, actor: User, term_id: str) -> DraftReleasePreview:
        """Summarize the current term's draft assignments for the release dialog."""
        self.enforce(actor, "hiring.admin")
        term = self.require_offer_term(term_id)
        versions = self.db.execute(
            select(Assignment.id, Assignment.revision)
            .where(Assignment.term_id == term_id, Assignment.status == Status.DRAFT)
            .order_by(Assignment.id)
        ).all()
        return DraftReleasePreview(
            count=len(versions),
            draft_signature=_draft_signature(
                (id, revision) for id, revision in versions
            ),
            default_deadline=term.hiring_deadline,
        )

    def release_drafts(
        self, actor: User, term_id: str, cmd: ReleaseDrafts
    ) -> ReleasedDrafts:
        """Open every reviewed draft atomically, with its own offer and assignment history."""
        self.enforce(actor, "hiring.admin")
        self.require_offer_term(term_id, lock="exclusive")
        mutation = Mutation(self.db, actor, f"release-drafts/{term_id}", cmd)
        if mutation.result is not None:
            assert "affected_ids" in mutation.result
            return ReleasedDrafts(released_count=len(mutation.result["affected_ids"]))
        at = records.now()
        require(cmd.deadline > at, "Choose a future response deadline.", 422)
        sections = selectinload(Assignment.course_site).selectinload(
            CourseSiteEntity.sections
        )
        rows = self.db.scalars(
            select(Assignment)
            .where(Assignment.term_id == term_id, Assignment.status == Status.DRAFT)
            .order_by(Assignment.id)
            .with_for_update(of=Assignment)
            .options(
                selectinload(Assignment.user),
                selectinload(Assignment.hiring_level),
                selectinload(Assignment.offers),
                sections.selectinload(SectionEntity.course),
                sections.selectinload(SectionEntity.staff).selectinload(
                    SectionMemberEntity.user
                ),
            )
            .execution_options(populate_existing=True)
        ).all()
        require(
            cmd.draft_signature
            == _draft_signature((row.id, row.revision) for row in rows),
            "The draft assignments changed. Review the updated count and confirm again.",
        )
        require(rows, "There are no draft assignments to release.")
        with self.db.begin_nested():
            for row in rows:
                self.publish(row, cmd.deadline, at, mutation)
                row.revision += 1
                row.modified = at.replace(tzinfo=None)
        mutation.finish(rows[0], affected_ids=[row.id for row in rows])
        return ReleasedDrafts(released_count=len(rows))

    def publish(
        self,
        row: Assignment,
        deadline: datetime,
        at: datetime,
        mutation: Mutation,
        action: Literal["Send", "Reopen"] = "Send",
    ) -> None:
        """Snapshot the offered terms and record the release on this appointment's timeline."""
        before = row.status.value
        snapshot = records.draft_terms(row)
        records.require_instructor_contact(snapshot)
        row.offer_version += 1
        row.status = Status.SENT
        offer = Offer(
            version=row.offer_version,
            issued_by=mutation.actor.id,
            issued_at=at,
            initial_deadline=deadline,
            deadline=deadline,
            terms=snapshot,
        )
        row.offers.append(offer)
        self.db.flush()
        mutation.log(row, action, before, deadline=deadline, terms=snapshot)

    def change_level(
        self, row: Assignment, cmd: Action, mutation: Mutation, at: datetime
    ) -> schema.CommandDetails:
        """Update the current level and open a payroll instruction for an accepted paid hire."""
        if cmd.terms is None or cmd.deadline is not None:
            raise HTTPException(
                422, "Select a hiring level to change the existing terms."
            )
        before = records.terms(row)
        require(
            cmd.terms.level_id != before["level_id"],
            "Select a different hiring level.",
            422,
        )
        selected = self.active_level(cmd.terms.level_id)
        level = records.level_terms(selected)
        require(
            row.status == Status.SENT or level["credit"] == before["credit"],
            "Choose a level on the accepted appointment’s paid or course-credit track.",
            422,
        )
        # Keep the issued course and contacts even if the course roster has since changed.
        updated: schema.OfferTerms = {**before, **level}
        updated.pop("hours", None)
        row.hiring_level = selected
        records.issued_offer(row).updated_terms = updated
        event = mutation.log(
            row,
            cmd.action,
            row.status.value,
            before_terms=before,
            updated_terms=updated,
        )
        if row.status in HIRED and not updated["credit"]:
            return self.payroll.appointment_change(
                row, event, updated, at, LEVEL_CHANGE
            )
        return {}

    def reassign_course(
        self, row: Assignment, site_id: int, mutation: Mutation, at: datetime
    ) -> schema.CommandDetails:
        """Move the issued appointment and notify payroll if HR has worked on it."""
        site = self.get(CourseSiteEntity, site_id)
        require(site.term_id == row.term_id, "Choose a course in the same term.", 422)
        require(site.id != row.course_site_id, "Choose a different course.", 422)
        destination = records.course_terms(site)
        records.require_instructor_contact(destination)
        before = records.terms(row)
        updated: schema.OfferTerms = {**before, **destination}
        previous_site_id = row.course_site_id
        previous_review_id = row.application_review_id
        row.course_site = site
        # The source instructor's review belongs to the previous course.
        row.application_review_id = None
        records.issued_offer(row).updated_terms = updated
        event = mutation.log(
            row,
            "Reassign Course",
            row.status.value,
            previous_course_site_id=previous_site_id,
            new_course_site_id=site.id,
            previous_application_review_id=previous_review_id,
            before_terms=before,
            updated_terms=updated,
        )
        if (
            row.status in HIRED
            and not updated["credit"]
            and self.payroll.work_started(row)
        ):
            return self.payroll.appointment_change(
                row, event, updated, at, COURSE_CHANGE
            )
        return {}

    def act(self, actor: User, row_id: int, cmd: Action) -> schema.CommandResult:
        """Check the caller, offer version and available actions before advancing an appointment."""
        hr = cmd.action in PAID_ACTIONS
        self.enforce(actor, "hiring.onboarding" if hr else "hiring.admin")
        mutation = Mutation(self.db, actor, f"assignment/{row_id}", cmd)
        if mutation.result:
            return mutation.result
        if hr:
            # The same student/term lock is acquired before every paid workflow row lock.
            owner = self.db.execute(
                select(Assignment.user_id, Assignment.term_id).where(
                    Assignment.id == row_id, Assignment.status.in_(HIRED)
                )
            ).one_or_none()
            if owner is None:
                raise HTTPException(404, "Assignment not found.")
            user_id, term_id = owner
            self.lock_student_term(user_id, term_id)
        row = self.get(Assignment, row_id, True)
        if hr:
            require(row.status in HIRED, "Appointment not found.", 404)
        self.require_offer_term(row.term_id)
        at = records.now()
        offer = current_offer(row)
        require(
            (offer.id if offer else None) == cmd.offer_id,
            "Review the current issued version.",
        )
        if (
            cmd.action == "Verify term I-9"
            and records.state(row, at) in HIRED
            and not records.terms(row)["credit"]
        ):
            fact = records.term_i9(self.db, row)
            if fact and fact.stage in records.FINISHED_I9:
                return schema.CommandResult(
                    id=row.id,
                    revision=row.revision,
                    status=row.status.value,
                    completion_id=fact.id,
                    affected_ids=fact.affected_ids,
                )
        if self.expire(row, at) and cmd.action != "Reopen":
            self.db.commit()
            require(False, "This offer expired. Reload the assignment.")
        require(row.revision == cmd.revision, "The assignment has changed. Reload it.")
        before = row.status.value
        status = records.state(row, at)
        is_case = cmd.action in {"Authorize end", "Withdraw request", "Correct case"}
        fact = records.term_i9(self.db, row)
        stage = fact.stage if fact else records.NEEDS_REVIEW
        choices = records.allowed(
            row, "hr" if hr else "admin", status, stage, records.terms(row)["credit"]
        )
        # Previous clients could attest to a completed form, or confirm an existing
        # form and close one appointment together. Keep the same evidence requirements.
        legacy_verify = cmd.action == "Verify term I-9" and stage in {
            records.INVITED,
            records.SIGNED,
        }
        legacy_existing = (
            cmd.action == "Complete paid hiring" and not fact and cmd.confirmed
        )
        require(
            is_case
            or cmd.action in choices
            or (
                status in {Status.ACCEPTED, Status.AWAITING}
                and not records.terms(row)["credit"]
                and (legacy_verify or legacy_existing)
            ),
            "This action is unavailable for the current assignment.",
        )
        extra: schema.CommandDetails = {}
        if cmd.action == "Change Hiring Level":
            extra = self.change_level(row, cmd, mutation, at)
        elif cmd.course_site_id is not None:
            extra = self.reassign_course(row, cmd.course_site_id, mutation, at)
        elif cmd.action in ("Send", "Extend", "Reopen"):
            if cmd.deadline is None or cmd.deadline <= at:
                raise HTTPException(422, "Choose a future response deadline.")
            if cmd.action == "Extend":
                offer = records.issued_offer(row)
                require(
                    cmd.deadline > offer.deadline,
                    "The extension must be later than the current deadline.",
                )
                old = offer.deadline
                offer.deadline = cmd.deadline
                mutation.log(
                    row,
                    cmd.action,
                    before,
                    previous_deadline=old,
                    deadline=cmd.deadline,
                )
            else:
                if cmd.action == "Reopen":
                    require(cmd.confirmed, "Confirm the work is still needed.", 422)
                self.publish(row, cmd.deadline, at, mutation, cmd.action)
        elif cmd.action == "Withdraw":
            row.status = Status.WITHDRAWN
            mutation.log(row, cmd.action, before)
        elif hr:
            extra = self.paid(row, cmd, mutation, at)
        elif cmd.action == "Finalize credit":
            require(
                cmd.confirmed and cmd.evidence,
                "Record the credit coordinator’s enrollment confirmation.",
                422,
            )
            row.status = Status.COMPLETED
            mutation.log(row, cmd.action, before, confirmation=cmd.evidence)
        else:
            extra = self.payroll.report(row, cmd, mutation, at)
        row.revision += 1
        return mutation.finish(row, **extra)

    def i9_date_defaults(self, actor: User, term: str) -> dict[str, str | None]:
        """Return the last workday and explicit deadline entered for this term."""
        self.enforce(actor, "hiring.onboarding")
        workday = Event.details["first_work_on"].as_string()
        override = Event.request["section2_due_on"]
        previous = self.db.execute(
            select(workday, override.as_string())
            .join(Assignment, Assignment.id == Event.assignment_id)
            .where(
                Assignment.term_id == term,
                Event.sequence == 0,
                workday.is_not(None),
                Event.action.in_(
                    (
                        "Initiate I-9",
                        "Record Section 1 signed",
                        "Record Section 2 certified",
                        "Update I-9 dates",
                    )
                ),
                or_(
                    Event.request["first_work_on"].as_string().is_not(None),
                    override.is_not(None),
                ),
            )
            .order_by(Event.recorded_at.desc(), Event.id.desc())
            .limit(1)
        ).first()
        first_work_on, section2_due_on = previous or (None, None)
        return dict(first_work_on=first_work_on, section2_due_on=section2_due_on)

    def attach_i9(self, row: Assignment, fact: TermI9Entity) -> None:
        """Link an accepted appointment to its student’s term I-9 and update its hiring status."""
        row.i9_record = fact
        row.i9_requirement = (
            "No new I-9 required"
            if fact.stage == records.ON_FILE
            else "New I-9 required"
        )
        if row.status != Status.COMPLETED:
            row.status = (
                Status.ACCEPTED
                if fact.stage in records.FINISHED_I9
                else Status.AWAITING
            )

    def paid(
        self, row: Assignment, cmd: Action, mutation: Mutation, at: datetime
    ) -> schema.CommandDetails:
        """Record the HR milestone and propagate shared I-9 progress across eligible appointments."""
        before = row.status.value
        fact = records.term_i9(self.db, row)
        row.hr_started_at = row.hr_started_at or at
        if cmd.action == "Record HR start":
            require(
                cmd.occurred_at and cmd.occurred_at <= at,
                "Enter the actual processing start time.",
                422,
            )
            row.hr_started_at = cmd.occurred_at
            mutation.log(row, cmd.action, before, started_at=row.hr_started_at)
            return {}
        if cmd.action == "Complete paid hiring" and fact:
            require(fact.stage in records.FINISHED_I9, "Complete the I-9 review first.")
            row.status = Status.COMPLETED
            mutation.log(row, cmd.action, before, completion_id=fact.id)
            return {}
        stage = records.I9_ACTIONS.get(cmd.action)
        if cmd.action == "Update I-9 dates" and fact:
            stage = fact.stage
        elif cmd.action == "Verify term I-9":
            stage = records.CERTIFIED
        elif cmd.action == "Complete paid hiring":
            stage = records.ON_FILE
        if stage is None:
            raise HTTPException(
                409, "This action is unavailable for the current I-9 stage."
            )
        if (
            stage in {records.SIGNED, *records.FINISHED_I9}
            and cmd.action != "Update I-9 dates"
        ):
            require(
                cmd.confirmed,
                "Confirm the recorded milestone in the UNC I-9 system.",
                422,
            )
        if not fact:
            fact = TermI9Entity(
                user_id=row.user_id,
                term_id=row.term_id,
                source_assignment_id=row.id,
                recorded_at=at,
                recorded_by=mutation.actor.id,
                affected_ids=[],
                stage=stage,
            )
            self.db.add(fact)
            self.db.flush()
        prior = row.i9_record_id
        fact.stage = stage
        if stage in records.FINISHED_I9:
            fact.completed_at = at
        workday_changed = (
            cmd.first_work_on is not None and cmd.first_work_on != fact.first_work_on
        )
        clear_override = (
            "section2_due_on" in cmd.model_fields_set and cmd.section2_due_on is None
        )
        if workday_changed:
            fact.first_work_on = cmd.first_work_on
        if fact.first_work_on and (workday_changed or clear_override):
            due = fact.first_work_on
            for _ in range(3):
                due = records.next_business_day(due)
            fact.section2_due_on = due
        if cmd.section2_due_on is not None:
            require(
                fact.first_work_on and cmd.section2_due_on >= fact.first_work_on,
                "Enter a Section 2 deadline on or after the first paid workday.",
                422,
            )
            fact.section2_due_on = cmd.section2_due_on
        candidates = self.db.scalars(
            select(Assignment)
            .where(
                Assignment.user_id == row.user_id,
                Assignment.term_id == row.term_id,
                Assignment.status.in_(HIRED),
                Assignment.i9_record_id == prior,
            )
            .order_by(Assignment.id)
            .with_for_update(of=Assignment)
        ).all()
        peers = [
            p
            for p in candidates
            if records.state(p, at) in HIRED
            and not records.terms(p)["credit"]
            and (p.status != Status.COMPLETED or prior)
        ]
        ids = [p.id for p in peers]
        fact.affected_ids = ids
        for peer in [row, *(p for p in peers if p.id != row.id)]:
            previous = peer.status.value
            self.attach_i9(peer, fact)
            if peer == row and cmd.action == "Complete paid hiring":
                peer.status = Status.COMPLETED
            if peer != row:
                peer.revision += 1
                peer.modified = at.replace(tzinfo=None)
            mutation.log(
                peer,
                cmd.action,
                previous,
                stage=stage,
                affected_ids=ids,
                source_assignment_id=row.id,
                first_work_on=fact.first_work_on,
                section2_due_on=fact.section2_due_on,
            )
        return {"completion_id": fact.id, "affected_ids": ids}

    def onboarding(
        self, actor: User, row_id: int, cmd: Onboarding
    ) -> schema.CommandResult:
        """Store only the payroll fields supplied for the current accepted paid appointment."""
        self.enforce(actor, "hiring.onboarding")
        m = Mutation(self.db, actor, f"onboarding/{row_id}", cmd)
        if m.result:
            return m.result
        row = self.db.scalar(
            select(Assignment)
            .where(Assignment.id == row_id, Assignment.status.in_(HIRED))
            .with_for_update()
            .execution_options(populate_existing=True)
        )
        if row is None:
            raise HTTPException(404, "Appointment not found.")
        self.require_offer_term(row.term_id)
        require(
            row.revision == cmd.revision
            and records.state(row, records.now()) in HIRED
            and not records.terms(row)["credit"],
            "Choose a current accepted paid appointment.",
        )
        changes = cmd.model_dump(
            include={"position_number", "epar", "notes"}, exclude_unset=True
        )
        require(changes, "Choose at least one onboarding field.", 422)
        for field, value in changes.items():
            setattr(row, field, value)
        row.revision += 1
        m.log(row, "Edit onboarding", row.status.value, **changes)
        return m.finish(row)
