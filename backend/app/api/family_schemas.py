from datetime import date
from typing import Annotated, Literal
from uuid import UUID

from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, StringConstraints, model_validator

from app.core.security import utc_now

Text = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]
Role = Literal['self', 'caregiver']
Scope = Literal['reports', 'medications', 'metrics', 'follow_ups', 'notifications']
MetricType = Literal['blood_pressure_systolic', 'blood_pressure_diastolic', 'blood_glucose', 'heart_rate', 'weight',
                     'body_temperature', 'blood_oxygen', 'other']


class Input(BaseModel):
    model_config = ConfigDict(extra='forbid', hide_input_in_errors=True)


class Login(Input):
    username: Annotated[str, Field(min_length=1, max_length=100)]
    password: Annotated[str, Field(min_length=1, max_length=128)]


class Refresh(Input):
    refresh_token: Annotated[str, Field(min_length=1, max_length=500)]


class FamilyCreate(Input):
    name: Text


class MemberCreate(Input):
    name: Text
    family_role: Text
    user_id: UUID | None = None
    access_role: Role = 'self'

    @model_validator(mode='after')
    def valid_invitation(self):
        if self.user_id is None and (self.access_role == 'caregiver' or 'user_id' in self.model_fields_set):
            raise ValueError('An eligible invited account is required')
        return self


class MemberPatch(Input):
    member_id: UUID
    name: Text | None = None
    family_role: Text | None = None
    access_role: Role | None = None

    @model_validator(mode='after')
    def require_changes(self):
        changes = self.model_dump(exclude_unset=True, exclude={'member_id'})
        if not changes or None in changes.values():
            raise ValueError('Supply at least one member field')
        return self


class GrantCreate(Input):
    grantee_user_id: UUID
    scopes: Annotated[list[Scope], Field(min_length=1, max_length=5)]
    expires_at: AwareDatetime | None = None

    @model_validator(mode='after')
    def valid_grant(self):
        if len(set(self.scopes)) != len(self.scopes):
            raise ValueError('Scopes must be unique')
        if 'expires_at' in self.model_fields_set and (not self.expires_at or self.expires_at <= utc_now()):
            raise ValueError('Expiry must be in the future')
        return self


class ProfileWrite(Input):
    birth_date: date | None = None
    allergies: list[Text] = Field(default_factory=list, max_length=50)
    chronic_conditions: list[Text] = Field(default_factory=list, max_length=50)


class ProfilePatch(ProfileWrite):
    @model_validator(mode='after')
    def require_changes(self):
        if not self.model_fields_set:
            raise ValueError('Supply at least one profile field')
        return self
