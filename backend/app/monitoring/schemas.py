from datetime import date
from typing import Annotated, Literal
from uuid import UUID

from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, StrictBool, StrictFloat, StringConstraints

from app.api.family_schemas import MetricType


class Payload(BaseModel):
    model_config = ConfigDict(extra='forbid', str_strip_whitespace=True, allow_inf_nan=False)


class MeasurementCondition(Payload):
    glucose_context: Literal['fasting', 'post_meal', 'random'] | None = None
    posture: Literal['seated', 'standing', 'lying'] | None = None
    symptomatic: StrictBool = False
    chest_pain: StrictBool = False
    sweating: StrictBool = False
    altered_consciousness: StrictBool = False
    dyspnea: StrictBool = False
    neurologic_change: StrictBool = False


class MetricCreate(Payload):
    family_id: UUID
    member_id: UUID
    metric_name: str = Field(min_length=1, max_length=100)
    type: MetricType
    value: StrictFloat
    unit: str = Field(min_length=1, max_length=32)
    measured_at: AwareDatetime
    source: Literal['manual', 'simulated_device'] = 'manual'
    measurement_condition: MeasurementCondition | None = None


class ChronicGoal(Payload):
    metric_type: MetricType
    target_value: float
    unit: str = Field(min_length=1, max_length=32)
    source: Literal['doctor_instruction']
    instruction_note: str | None = Field(default=None, max_length=200)


class ChronicPlanCreate(Payload):
    family_id: UUID
    member_id: UUID
    condition_name: str = Field(min_length=1, max_length=100)
    doctor_goal: list[ChronicGoal] = Field(min_length=1, max_length=20)
    start_date: date
    review_date: date | None = None


class MonitoringScheduleCreate(Payload):
    family_id: UUID
    member_id: UUID
    plan_id: UUID | None = None
    metric_type: MetricType
    frequency: Literal['once', 'daily', 'weekly']
    measurement_condition: MeasurementCondition | None = None
    next_due_at: AwareDatetime


class FollowUpQuestionnaire(Payload):
    class Answers(Payload):
        monitored_as_planned: StrictBool
        review_scheduled: StrictBool
        concerns_for_doctor: list[Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]] = Field(default_factory=list, max_length=10)

    answers: Answers


class NotificationCreate(Payload):
    member_id: UUID
    kind: Literal['risk_alert', 'follow_up']
    resource_id: UUID


class VisitPackageCreate(Payload):
    family_id: UUID
    member_id: UUID
    from_at: AwareDatetime = Field(alias='from')
    to_at: AwareDatetime = Field(alias='to')

    model_config = ConfigDict(extra='forbid', populate_by_name=True, str_strip_whitespace=True, allow_inf_nan=False)
