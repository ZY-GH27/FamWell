from datetime import date
from decimal import Decimal
from typing import Annotated, Literal
from uuid import UUID

from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, StringConstraints, field_validator, model_validator

Source = Literal['manual', 'prescription_photo']
Population = Literal['over_65', 'under_18', 'pregnant', 'breastfeeding', 'renal_impairment', 'hepatic_impairment']
LocalTime = Annotated[str, StringConstraints(pattern=r'^([01][0-9]|2[0-3]):[0-5][0-9]$')]


class Input(BaseModel):
    model_config = ConfigDict(extra='forbid', str_strip_whitespace=True, allow_inf_nan=False)


class DraftPatch(Input):
    drug_id: UUID | None = None
    source: Source = 'manual'
    doctor: str | None = Field(default=None, min_length=1, max_length=100)
    issued_on: date | None = None
    dose_value: Decimal | None = Field(default=None, gt=0, le=1_000_000, decimal_places=6)
    unit: str | None = Field(default=None, min_length=1, max_length=32)
    frequency: int | None = Field(default=None, ge=1, le=12, strict=True)
    route: str | None = Field(default=None, min_length=1, max_length=80)
    course_start: date | None = None
    course_end: date | None = None
    daily_times: list[LocalTime] | None = Field(default=None, min_length=1, max_length=12)
    special_populations: list[Population] | None = Field(default=None, max_length=6)

    @field_validator('daily_times', 'special_populations')
    @classmethod
    def distinct_sorted(cls, values):
        if values is not None and len(values) != len(set(values)):
            raise ValueError('Duplicate entries')
        return sorted(values) if values is not None else None


class DraftCreate(DraftPatch):
    member_id: UUID
    family_id: UUID


class Confirm(Input):
    instruction_confirmed: Literal[True]
    days: int = Field(default=30, ge=1, le=90, strict=True)

    @field_validator('instruction_confirmed', mode='before')
    @classmethod
    def explicit_confirmation(cls, value):
        if value is not True:
            raise ValueError('Explicit confirmation is required')
        return value


class CandidateSearch(Input):
    query: str = Field(min_length=1, max_length=100)


class Checkin(Input):
    plan_id: UUID
    scheduled_at: AwareDatetime
    status: Literal['taken', 'skipped']
    actual_at: AwareDatetime | None = None

    @model_validator(mode='after')
    def actual_for_taken_only(self):
        if self.status == 'skipped' and self.actual_at is not None:
            raise ValueError('Skipped events do not have a dose time')
        return self


class Explanation(Input):
    question: str | None = Field(default=None, max_length=1000)
