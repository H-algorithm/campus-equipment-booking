from __future__ import annotations

import uuid
from typing import Annotated, Literal

from pydantic import (
    AwareDatetime,
    BaseModel,
    ConfigDict,
    EmailStr,
    Field,
    model_validator,
)

from app.models import ReservationStatus, Role

Password = Annotated[str, Field(min_length=12, max_length=128)]
ShortText = Annotated[str, Field(min_length=1, max_length=160)]


class ApiModel(BaseModel):
    model_config = ConfigDict(from_attributes=True, extra="forbid", str_strip_whitespace=True)


class Message(ApiModel):
    message: str


class SessionOut(ApiModel):
    id: uuid.UUID
    created_at: AwareDatetime
    expires_at: AwareDatetime
    revoked_at: AwareDatetime | None
    is_current: bool
    ip_address: str | None


class LoginRequest(ApiModel):
    email: EmailStr
    password: Annotated[str, Field(min_length=1, max_length=256)]


class UserSummary(ApiModel):
    id: uuid.UUID
    email: EmailStr
    full_name: str


class UserOut(UserSummary):
    role: Role
    is_active: bool
    created_at: AwareDatetime
    updated_at: AwareDatetime


class UserCreate(ApiModel):
    email: EmailStr
    full_name: ShortText
    role: Role = Role.MEMBER
    password: Password


class UserUpdate(ApiModel):
    full_name: ShortText | None = None
    role: Role | None = None
    is_active: bool | None = None


class PasswordReset(ApiModel):
    new_password: Password


class EquipmentSummary(ApiModel):
    id: uuid.UUID
    name: str
    asset_tag: str
    category: str
    location: str
    is_active: bool


class EquipmentCreate(ApiModel):
    name: ShortText
    asset_tag: Annotated[str, Field(min_length=2, max_length=64, pattern=r"^[A-Za-z0-9._-]+$")]
    category: ShortText
    description: Annotated[str, Field(max_length=2000)] = ""
    location: ShortText
    max_loan_hours: Annotated[int, Field(ge=1, le=720)] = 24
    booking_horizon_days: Annotated[int, Field(ge=1, le=365)] = 30


class EquipmentUpdate(ApiModel):
    name: ShortText | None = None
    asset_tag: (
        Annotated[str, Field(min_length=2, max_length=64, pattern=r"^[A-Za-z0-9._-]+$")] | None
    ) = None
    category: ShortText | None = None
    description: Annotated[str, Field(max_length=2000)] | None = None
    location: ShortText | None = None
    max_loan_hours: Annotated[int, Field(ge=1, le=720)] | None = None
    booking_horizon_days: Annotated[int, Field(ge=1, le=365)] | None = None
    is_active: bool | None = None


class EquipmentOut(EquipmentSummary):
    description: str
    max_loan_hours: int
    booking_horizon_days: int
    managers: list[UserSummary]
    created_at: AwareDatetime
    updated_at: AwareDatetime


class ManagerAssignment(ApiModel):
    user_ids: list[uuid.UUID] = Field(default_factory=list, max_length=50)


class AvailabilityQuery(ApiModel):
    starts_at: AwareDatetime
    ends_at: AwareDatetime


class AvailabilityOut(ApiModel):
    available: bool
    reservation_conflict: bool
    maintenance_conflict: bool


class ReservationCreate(ApiModel):
    equipment_id: uuid.UUID
    starts_at: AwareDatetime
    ends_at: AwareDatetime
    purpose: Annotated[str, Field(min_length=3, max_length=1000)]

    @model_validator(mode="after")
    def validate_order(self) -> ReservationCreate:
        if self.ends_at <= self.starts_at:
            raise ValueError("ends_at must be later than starts_at")
        return self


class TransitionRequest(ApiModel):
    note: Annotated[str, Field(max_length=1000)] | None = None


class ReservationOut(ApiModel):
    id: uuid.UUID
    equipment: EquipmentSummary
    requester: UserSummary
    purpose: str
    starts_at: AwareDatetime
    ends_at: AwareDatetime
    status: ReservationStatus
    reviewer: UserSummary | None
    reviewed_at: AwareDatetime | None
    review_note: str | None
    checked_out_by: UserSummary | None
    checked_out_at: AwareDatetime | None
    returned_by: UserSummary | None
    returned_at: AwareDatetime | None
    created_at: AwareDatetime
    updated_at: AwareDatetime


class MaintenanceCreate(ApiModel):
    equipment_id: uuid.UUID
    reason: Annotated[str, Field(min_length=3, max_length=1000)]
    starts_at: AwareDatetime
    ends_at: AwareDatetime

    @model_validator(mode="after")
    def validate_order(self) -> MaintenanceCreate:
        if self.ends_at <= self.starts_at:
            raise ValueError("ends_at must be later than starts_at")
        return self


class MaintenanceUpdate(ApiModel):
    reason: Annotated[str, Field(min_length=3, max_length=1000)] | None = None
    starts_at: AwareDatetime | None = None
    ends_at: AwareDatetime | None = None


class MaintenanceOut(ApiModel):
    id: uuid.UUID
    equipment: EquipmentSummary
    reason: str
    starts_at: AwareDatetime
    ends_at: AwareDatetime
    created_by: UserSummary | None
    created_at: AwareDatetime
    updated_at: AwareDatetime


class AuditOut(ApiModel):
    id: uuid.UUID
    actor: UserSummary | None
    action: str
    entity_type: str
    entity_id: uuid.UUID | None
    details: dict[str, object]
    created_at: AwareDatetime


class Page[T](ApiModel):
    items: list[T]
    total: int
    page: int
    page_size: int


class HealthOut(ApiModel):
    status: Literal["ok"]


class DemoAccount(ApiModel):
    email: EmailStr
    role: Role
