from datetime import date, datetime
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field

from app.schemas.readings import MeterCreate


HeatingTypeLiteral = Literal["central", "gas_boiler", "electric"]
OfficeStatusLiteral = Literal["ok", "warning", "critical"]


class RegionOut(BaseModel):
    id: int
    code: str
    name: str
    center_lat: float
    center_lon: float
    default_zoom: int

    model_config = ConfigDict(from_attributes=True)


class MeterShortOut(BaseModel):
    id: int
    resource_type: str
    serial_number: str
    unit: str
    installed_at: date
    verification_interval_months: int
    next_verification_date: date
    is_active: bool

    model_config = ConfigDict(from_attributes=True)


class EquipmentShortOut(BaseModel):
    id: int
    equipment_type_code: str
    name: str
    power_kw: float | None
    install_year: int | None
    status: str
    custom_fields: dict[str, Any]

    model_config = ConfigDict(from_attributes=True)


class OfficeLatestKPIs(BaseModel):
    period_year: int
    period_month: int
    cost_rub_month: float
    cost_per_m2: float
    cost_per_visitor: float
    potential_saving_rub_month: float


class OfficeListItem(BaseModel):
    id: int
    postal_code: str
    name: str
    region_id: int
    region_name: str
    office_type_code: str
    address: str
    lat: float
    lon: float
    area_m2: float
    floors: int
    monthly_visitors: int
    heating_type: str
    efficiency_class: str
    status: OfficeStatusLiteral
    is_safety_alert: bool
    cost_rub_month: float
    cost_per_m2: float
    open_anomalies_count: int
    custom_fields: dict[str, Any]


class OfficeListResponse(BaseModel):
    items: list[OfficeListItem]
    total: int


class OfficeCreate(BaseModel):
    postal_code: str = Field(..., min_length=3, max_length=16)
    name: str = Field(..., min_length=2, max_length=255)
    region_id: int
    office_type_code: str = Field(..., min_length=2, max_length=32)
    address: str = Field(..., min_length=3, max_length=500)
    lat: float = Field(..., ge=-90.0, le=90.0)
    lon: float = Field(..., ge=-180.0, le=180.0)
    area_m2: float = Field(..., gt=0)
    floors: int = Field(default=1, ge=1, le=50)
    work_schedule: str = Field(..., min_length=2, max_length=255)
    monthly_visitors: int = Field(..., ge=0)
    heating_type: HeatingTypeLiteral
    manager_name: str | None = Field(default=None, max_length=255)
    engineer_name: str | None = Field(default=None, max_length=255)
    custom_fields: dict[str, Any] = Field(default_factory=dict)
    initial_meters: list[MeterCreate] = Field(default_factory=list)


class OfficeUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=255)
    office_type_code: str | None = Field(default=None, min_length=2, max_length=32)
    address: str | None = Field(default=None, min_length=3, max_length=500)
    lat: float | None = Field(default=None, ge=-90.0, le=90.0)
    lon: float | None = Field(default=None, ge=-180.0, le=180.0)
    area_m2: float | None = Field(default=None, gt=0)
    floors: int | None = Field(default=None, ge=1, le=50)
    work_schedule: str | None = Field(default=None, min_length=2, max_length=255)
    monthly_visitors: int | None = Field(default=None, ge=0)
    heating_type: HeatingTypeLiteral | None = None
    manager_name: str | None = Field(default=None, max_length=255)
    engineer_name: str | None = Field(default=None, max_length=255)
    custom_fields: dict[str, Any] | None = None


class OfficeDetail(BaseModel):
    id: int
    postal_code: str
    name: str
    region_id: int
    region_name: str
    office_type_code: str
    address: str
    lat: float
    lon: float
    area_m2: float
    floors: int
    work_schedule: str
    monthly_visitors: int
    heating_type: str
    manager_name: str | None
    engineer_name: str | None
    photos_json: list[str]
    custom_fields: dict[str, Any]
    created_at: datetime
    efficiency_class: str
    status: OfficeStatusLiteral
    is_safety_alert: bool
    open_anomalies_count: int
    latest_kpis: OfficeLatestKPIs
    meters: list[MeterShortOut]
    equipment: list[EquipmentShortOut]


class OfficePhotoUploadResponse(BaseModel):
    url: str
    photos: list[str]


class MapOfficePoint(BaseModel):
    id: int
    postal_code: str
    name: str
    address: str
    region_id: int
    office_type_code: str
    lat: float
    lon: float
    efficiency_class: str
    status: OfficeStatusLiteral
    is_safety_alert: bool
    cost_rub_month: float
    cost_per_m2: float
    top_problem_title: str | None
    potential_saving_rub_month: float


class MapSummary(BaseModel):
    total: int
    critical: int
    warning: int
    ok: int


class MapOfficesResponse(BaseModel):
    regions: list[RegionOut]
    offices: list[MapOfficePoint]
    summary: MapSummary
