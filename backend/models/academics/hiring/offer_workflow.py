"""Commands bind authenticated writes to the offer and revision on screen."""

from datetime import date
from typing import Annotated, Literal, Self
from uuid import UUID

from pydantic import (
    AwareDatetime,
    BaseModel,
    ConfigDict,
    EmailStr,
    Field,
    StringConstraints,
    model_validator,
)

Name = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=64)
]
Note = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=4000)
]


class PendingTAOffer(BaseModel):
    """Information the signed-in student needs to open an offer from home."""

    id: int
    course: str
    deadline: AwareDatetime


class Command(BaseModel):
    model_config = ConfigDict(extra="forbid")
    command_key: UUID


class ManualHire(BaseModel):
    first_name: Name
    last_name: Name
    pid: int = Field(ge=100000000, le=999999999)
    email: EmailStr = Field(max_length=254)


class DraftTerms(BaseModel):
    level_id: int
    model_config = ConfigDict(extra="forbid")


class NewDraft(Command, DraftTerms):
    term_id: str
    course_site_id: int
    user_id: int | None = None
    manual_hire: ManualHire | None = None
    application_review_id: int | None = None
    replacement_case_id: int | None = None

    @model_validator(mode="after")
    def identify_student(self) -> Self:
        if (self.user_id is None) == (self.manual_hire is None):
            raise ValueError(
                "Select one existing student or supply manual hire details."
            )
        return self


class VersionedCommand(Command):
    revision: int = Field(ge=0)


class EditDraft(VersionedCommand, DraftTerms):
    pass


class Decision(VersionedCommand):
    decision: Literal["Accept", "Decline"]


class Action(VersionedCommand):
    action: Literal[
        "Send",
        "Extend",
        "Change Hiring Level",
        "Reassign Course",
        "Withdraw",
        "Revise and resend",  # May replay a saved command from the previous workflow.
        "Reopen",
        "Initiate I-9",
        "Record Section 1 signed",
        "Record Section 2 certified",
        "Confirm existing I-9",
        "Update I-9 dates",
        "Verify term I-9",
        "Complete paid hiring",
        "Finalize credit",
        "Report change",  # May replay a previously filed conditional case.
        "Report resignation",
        "Authorize end",
        "Withdraw request",
        "Correct case",
        "Record HR start",
    ]
    offer_id: int | None = None
    course_site_id: int | None = Field(default=None, gt=0)
    deadline: AwareDatetime | None = None
    terms: DraftTerms | None = None
    confirmed: bool = False
    evidence: Note | None = None
    reported_on: date | None = None
    effective_on: date | None = None
    last_working_on: date | None = None
    case_id: int | None = None
    case_revision: int | None = None
    occurred_at: AwareDatetime | None = None
    release_confirmed: bool = False
    first_work_on: date | None = None
    section2_due_on: date | None = None

    @model_validator(mode="after")
    def separate_course_change(self) -> Self:
        if self.action == "Reassign Course":
            if self.course_site_id is None or self.terms or self.deadline:
                raise ValueError("Choose a destination course for the existing offer.")
        elif self.course_site_id is not None:
            raise ValueError("Use Reassign Course to change the course.")
        return self


class CaseAction(VersionedCommand):
    action: Literal[
        "Claim",
        "Take over",
        "Set follow-up",
        "Resolve",
        "Mark as Processed",
        "Acknowledge course change",
    ]
    evidence: Note | None = None
    follow_up_on: date | None = None


class Onboarding(VersionedCommand):
    position_number: str = Field(default="", max_length=128)
    epar: str = Field(default="", max_length=128)
    notes: str = Field(default="", max_length=4000)


class CycleSettings(BaseModel):
    default_deadline: AwareDatetime | None


class DraftReleasePreview(BaseModel):
    count: int
    draft_signature: str
    default_deadline: AwareDatetime | None


class ReleaseDrafts(Command):
    draft_signature: str = Field(pattern=r"^[0-9a-f]{64}$")
    deadline: AwareDatetime


class ReleasedDrafts(BaseModel):
    released_count: int


class I9DateDefaults(BaseModel):
    first_work_on: date | None
    section2_due_on: date | None


class AppointmentFilters(BaseModel):
    scope: Literal["all", "paid", "credit"] | None = None
    course: str = ""
    instructor: str = ""
    stage: str = ""
    missing: bool = False


class PayrollEdit(VersionedCommand):
    id: int
    position_number: str = Field(default="", max_length=128)
    epar: str = Field(default="", max_length=128)


class I9Appointment(VersionedCommand):
    id: int
    offer_id: int


class Invitation(I9Appointment):
    """An invitation already sent through UNC's I-9 system."""


class ExistingI9Confirmation(I9Appointment):
    """HR's confirmation that the existing UNC I-9 covers this employment."""

    confirmed: bool
