from datetime import date, datetime
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field


ResourceTypeLiteral = Literal["electricity", "heat", "water", "gas"]
ReadingSourceLiteral = Literal["manual", "csv", "photo_ai", "seed"]
VerificationStatusLiteral = Literal["ok", "due_soon", "overdue"]


class MeterCreate(BaseModel):
    resource_type: ResourceTypeLiteral
    serial_number: str = Field(..., min_length=2, max_length=128)
    unit: str = Field(..., min_length=1, max_length=32)
    installed_at: date
    verification_interval_months: int = Field(..., ge=1, le=240)
    next_verification_date: date


class MeterOut(BaseModel):
    id: int
    post_office_id: int
    resource_type: str
    serial_number: str
    unit: str
    installed_at: date
    verification_interval_months: int
    next_verification_date: date
    is_active: bool
    last_reading_value: float | None = None
    last_reading_date: date | None = None
    days_to_verification: int
    verification_status: VerificationStatusLiteral


class ReadingCreate(BaseModel):
    meter_id: int
    period_year: int = Field(..., ge=2020, le=2100)
    period_month: int = Field(..., ge=1, le=12)
    reading_date: date
    value_cumulative: float = Field(..., ge=0)
    is_counter_reset: bool = False
    confirm_anomaly: bool = False
    validation_note: str | None = None
    source: ReadingSourceLiteral = "manual"


class ReadingOut(BaseModel):
    id: int
    meter_id: int
    post_office_id: int
    postal_code: str | None = None
    post_office_name: str | None = None
    resource_type: str | None = None
    unit: str | None = None
    period_year: int
    period_month: int
    reading_date: date
    value_cumulative: float
    consumption: float
    cost_rub: float
    is_counter_reset: bool
    validation_status: str
    validation_note: str | None
    source: str
    created_at: datetime


class ReadingListResponse(BaseModel):
    items: list[ReadingOut]
    total: int


class RecalculatedAnomalyOut(BaseModel):
    id: int
    post_office_id: int
    resource_type: str
    period_year: int
    period_month: int
    anomaly_type: str
    severity: str
    is_safety_alert: bool
    deviation_pct: float
    overpay_rub_month: float
    explanation_text: str
    norm_ref: str
    status: str

    model_config = ConfigDict(from_attributes=True)


class ReadingCreateResponse(BaseModel):
    reading: ReadingOut
    recalculated_anomalies: list[RecalculatedAnomalyOut]


class ImportPreviewValidRow(BaseModel):
    row: int
    post_office_id: int
    postal_code: str
    meter_id: int
    resource_type: str
    period_year: int
    period_month: int
    reading_date: date
    value_cumulative: float
    calculated_consumption: float
    estimated_cost_rub: float
    is_counter_reset: bool = False
    confirm_anomaly: bool = False
    validation_note: str | None = None
    warning: str | None = None


class ImportPreviewErrorRow(BaseModel):
    row: int
    errors: list[str]
    raw: dict[str, Any] = Field(default_factory=dict)


class ImportPreviewResponse(BaseModel):
    valid_rows: list[ImportPreviewValidRow]
    error_rows: list[ImportPreviewErrorRow]
    preview_token: str


class ImportCommitRow(BaseModel):
    meter_id: int
    period_year: int = Field(..., ge=2020, le=2100)
    period_month: int = Field(..., ge=1, le=12)
    reading_date: date
    value_cumulative: float = Field(..., ge=0)
    is_counter_reset: bool = False
    confirm_anomaly: bool = False
    validation_note: str | None = None


class ImportCommitRequest(BaseModel):
    rows: list[ImportCommitRow]


class ImportCommitResponse(BaseModel):
    imported_count: int
    anomalies_created: int
