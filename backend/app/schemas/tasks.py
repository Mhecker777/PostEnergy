from datetime import date, datetime
from typing import Any, Literal

from pydantic import BaseModel, Field


TaskTypeLiteral = Literal["cleaning", "to", "verification", "repair"]
TaskStatusLiteral = Literal["planned", "in_progress", "done", "overdue"]
VerificationSeverityLiteral = Literal["warning", "critical"]


class TaskCreate(BaseModel):
    post_office_id: int
    meter_id: int | None = None
    task_type_code: TaskTypeLiteral
    title: str = Field(..., min_length=2, max_length=255)
    description: str | None = None
    contractor_name: str | None = Field(default=None, max_length=255)
    status: TaskStatusLiteral = "planned"
    due_date: date
    recurrence_rule: str | None = Field(default=None, max_length=64)
    estimated_cost_rub: float | None = Field(default=None, ge=0)
    custom_fields: dict[str, Any] = Field(default_factory=dict)


class TaskUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=2, max_length=255)
    description: str | None = None
    contractor_name: str | None = Field(default=None, max_length=255)
    status: TaskStatusLiteral | None = None
    due_date: date | None = None
    completed_at: datetime | None = None
    estimated_cost_rub: float | None = Field(default=None, ge=0)
    actual_cost_rub: float | None = Field(default=None, ge=0)
    custom_fields: dict[str, Any] | None = None


class TaskOut(BaseModel):
    id: int
    post_office_id: int
    postal_code: str | None = None
    post_office_name: str | None = None
    meter_id: int | None
    task_type_code: str
    title: str
    description: str | None
    contractor_name: str | None
    status: str
    due_date: date
    completed_at: datetime | None
    recurrence_rule: str | None
    estimated_cost_rub: float | None
    actual_cost_rub: float | None
    proof_photo_url: str | None
    custom_fields: dict[str, Any]
    created_by: int | None
    created_at: datetime


class TaskProofPhotoResponse(BaseModel):
    proof_photo_url: str


class VerificationRiskItem(BaseModel):
    meter_id: int
    post_office_id: int
    postal_code: str
    post_office_name: str
    resource_type: str
    serial_number: str
    next_verification_date: date
    days_left: int
    severity: VerificationSeverityLiteral
    risk_rub_month: float


class VerificationRiskResponse(BaseModel):
    total_risk_rub_month: float
    items: list[VerificationRiskItem]
