from datetime import date, datetime
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field


class TariffCreate(BaseModel):
    region_id: int
    resource_type: Literal["electricity", "heat", "water", "gas"]
    unit: str = Field(..., min_length=1, max_length=32)
    rate_rub: float = Field(..., gt=0)
    effective_from: date
    effective_to: date | None = None


class TariffOut(BaseModel):
    id: int
    region_id: int
    region_code: str | None = None
    region_name: str | None = None
    resource_type: str
    unit: str
    rate_rub: float
    effective_from: date
    effective_to: date | None


class WeatherUpsert(BaseModel):
    region_id: int
    year: int = Field(..., ge=2020, le=2100)
    month: int = Field(..., ge=1, le=12)
    avg_temp_c: float = Field(..., ge=-60.0, le=60.0)
    days_in_month: int = Field(..., ge=28, le=31)
    source: Literal["seed", "open_meteo", "manual"] = "manual"


class WeatherOut(BaseModel):
    id: int
    region_id: int
    region_code: str | None = None
    region_name: str | None = None
    year: int
    month: int
    avg_temp_c: float
    days_in_month: int
    hdd_gsop: float
    source: str


class WeatherSyncResponse(BaseModel):
    year: int
    month: int
    synced_regions: int
    fallback_regions: int
    mode: Literal["open_meteo", "fallback"]


class AuditLogOut(BaseModel):
    id: int
    user_id: int | None
    user_role: str
    action: str
    entity_type: str
    entity_id: int | None
    diff_json: dict[str, Any]
    ip_address: str | None
    created_at: datetime

    model_config = ConfigDict(from_attributes=True)


class OneCAccrualItem(BaseModel):
    postal_code: str
    post_office_name: str
    region_code: str
    resource_type: str
    unit: str
    consumption: float
    amount_rub: float
    meters_count: int


class OneCAccrualsResponse(BaseModel):
    period: str
    total_amount_rub: float
    items: list[OneCAccrualItem]


class OneCReadingInput(BaseModel):
    postal_code: str = Field(..., min_length=3, max_length=16)
    resource_type: Literal["electricity", "heat", "water", "gas"]
    period_year: int = Field(..., ge=2020, le=2100)
    period_month: int = Field(..., ge=1, le=12)
    reading_date: date
    value_cumulative: float = Field(..., ge=0)
    is_counter_reset: bool = False
    confirm_anomaly: bool = False
    validation_note: str | None = None


class OneCReadingsBatchRequest(BaseModel):
    readings: list[OneCReadingInput]


class OneCReadingsBatchResponse(BaseModel):
    accepted_count: int
    errors: list[dict[str, Any]]
