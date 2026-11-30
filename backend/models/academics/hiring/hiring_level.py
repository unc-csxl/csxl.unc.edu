from enum import Enum

from typing import Literal
from pydantic import BaseModel, model_validator

__authors__ = ["Ajay Gandecha"]
__copyright__ = "Copyright 2024"
__license__ = "MIT"


class HiringLevelClassification(Enum):
    IOR = "Instructor of Record"
    PHD = "PhD"
    MS = "MS"
    UG = "UG"


type HiringCatalog = Literal["all", "legacy", "offers"]


class HiringLevel(BaseModel):
    id: int | None = None
    title: str
    salary: float
    load: float
    classification: HiringLevelClassification
    is_active: bool
    catalog: HiringCatalog = "all"
    course_credit: bool = False

    @model_validator(mode="after")
    def credit_terms(self) -> "HiringLevel":
        if self.course_credit and (
            self.salary != 0 or self.classification != HiringLevelClassification.UG
        ):
            raise ValueError(
                "Credit levels require undergraduate classification and zero semester pay."
            )
        return self
