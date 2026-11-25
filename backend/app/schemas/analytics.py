from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field


AnomalyStatusLiteral = Literal["open", "acknowledged", "resolved"]
RecommendationStatusLiteral = Literal["new", "in_progress", "implemented", "dismissed"]
WhatIfScopeLiteral = Literal["network", "region", "office"]


class AnomalyOut(BaseModel):
    id: int
    post_office_id: int
    postal_code: str | None = None
    post_office_name: str | None = None
    resource_type: str
    period_year: int
    period_month: int
    anomaly_type: str
    severity: str
    is_safety_alert: bool
    actual_value: float
    baseline_value: float
    deviation_pct: float
    overpay_rub_month: float
    explanation_text: str
    norm_ref: str
    status: str
    created_at: datetime


class AnomalyStatusUpdate(BaseModel):
    status: Literal["acknowledged", "resolved"]


class RecommendationOut(BaseModel):
    id: int
    post_office_id: int
    postal_code: str | None = None
    post_office_name: str | None = None
    anomaly_id: int | None
    measure_code: str
    title: str
    explanation_text: str
    action_steps_json: list[str]
    saving_rub_month: float
    saving_rub_year: float
    capex_rub: float
    payback_months: float | None
    norm_ref: str
    status: str
    created_at: datetime


class RecommendationStatusUpdate(BaseModel):
    status: RecommendationStatusLiteral


class NetworkKPIs(BaseModel):
    total_cost_rub: float
    yoy_delta_pct: float
    cost_per_m2: float
    cost_per_visitor: float
    fz261_target_pct: float = -3.0
    fz261_actual_pct: float
    fz261_on_track: bool
    open_anomalies: int
    safety_alerts: int
    potential_saving_rub_year: float


class MonthlySeriesPoint(BaseModel):
    period: str
    year: int
    month: int
    electricity_cost_rub: float
    heat_cost_rub: float
    water_cost_rub: float
    gas_cost_rub: float
    total_cost_rub: float
    electricity_qty: float
    heat_qty: float
    water_qty: float
    gas_qty: float


class ResourceBreakdownItem(BaseModel):
    resource_type: str
    cost_rub: float
    consumption: float
    share_pct: float


class RegionBreakdownItem(BaseModel):
    region_id: int
    region_code: str
    region_name: str
    offices_count: int
    total_cost_rub: float
    cost_per_m2: float
    open_anomalies: int


class OfficeHighlightItem(BaseModel):
    post_office_id: int
    postal_code: str
    name: str
    region_name: str
    efficiency_class: str
    cost_per_m2: float
    yoy_delta_pct: float
    open_anomalies: int
    potential_saving_rub_month: float


class NetworkAnalyticsResponse(BaseModel):
    kpis: NetworkKPIs
    monthly_series: list[MonthlySeriesPoint]
    resource_breakdown: list[ResourceBreakdownItem]
    region_breakdown: list[RegionBreakdownItem]
    top_problem_offices: list[OfficeHighlightItem]
    top_green_offices: list[OfficeHighlightItem]


class OfficeKPIsDetail(BaseModel):
    period_year: int
    period_month: int
    total_cost_rub: float
    yoy_delta_pct: float
    cost_per_m2: float
    cost_per_visitor: float
    electricity_per_m2: float
    heat_per_m2_gsop: float
    open_anomalies_count: int


class ClusterBenchmark(BaseModel):
    cluster_label: str
    office_cost_per_m2: float
    cluster_median_cost_per_m2: float
    deviation_pct: float


class OfficeAnalyticsResponse(BaseModel):
    office_kpis: OfficeKPIsDetail
    efficiency_class: str
    gsop_verdict_text: str
    monthly_series_by_resource: list[MonthlySeriesPoint]
    cluster_benchmark: ClusterBenchmark
    anomalies: list[AnomalyOut]
    recommendations: list[RecommendationOut]


class CompareOfficeRow(BaseModel):
    post_office_id: int
    postal_code: str
    name: str
    region_id: int
    region_name: str
    office_type_code: str
    heating_type: str
    area_m2: float
    efficiency_class: str
    electricity_per_m2: float
    heat_per_m2_gsop: float
    cost_per_m2: float
    cost_per_visitor: float
    yoy_delta_pct: float
    total_cost_rub: float


class WhatIfMeasures(BaseModel):
    led_upgrade: float = Field(default=0.0, ge=0.0, le=100.0)
    night_heating: float = Field(default=0.0, ge=0.0, le=100.0)
    fix_leaks: float = Field(default=0.0, ge=0.0, le=100.0)
    motion_sensors: float = Field(default=0.0, ge=0.0, le=100.0)
    pc_signage_schedule: float = Field(default=0.0, ge=0.0, le=100.0)


class WhatIfRequest(BaseModel):
    scope: WhatIfScopeLiteral = "network"
    region_id: int | None = None
    post_office_id: int | None = None
    measures: WhatIfMeasures


class WhatIfResourceResult(BaseModel):
    resource_type: str
    baseline_year_rub: float
    projected_year_rub: float
    saving_year_rub: float
    saving_pct: float


class WhatIfResponse(BaseModel):
    baseline_cost_year_rub: float
    projected_cost_year_rub: float
    saving_year_rub: float
    saving_pct: float
    capex_rub: float
    payback_months: float | None
    fz261_achieved: bool
    by_resource: list[WhatIfResourceResult]


class HrRatingItem(BaseModel):
    rank: int
    post_office_id: int
    postal_code: str
    name: str
    region_name: str
    efficiency_class: str
    total_score: float
    energy_score: float
    sla_score: float
    discipline_score: float
    yoy_energy_delta_pct: float

    model_config = ConfigDict(from_attributes=True)


class HrRatingResponse(BaseModel):
    saved_staff_hours_month: float
    ranking: list[HrRatingItem]
