from dataclasses import dataclass
import math

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db.models.office import Meter, MeterReading, PostOffice
from app.schemas.analytics import (
    WhatIfMeasures,
    WhatIfRequest,
    WhatIfResourceResult,
    WhatIfResponse,
)


@dataclass(frozen=True)
class MeasureSpec:
    """Configuration for a standard energy-saving measure in the What-If simulator."""

    code: str
    resource_effects: dict[str, float]
    capex_per_m2: float
    capex_per_office: float


MEASURE_SPECS: dict[str, MeasureSpec] = {
    "led_upgrade": MeasureSpec(
        code="led_upgrade",
        resource_effects={"electricity": 0.28},
        capex_per_m2=220.0,
        capex_per_office=0.0,
    ),
    "night_heating": MeasureSpec(
        code="night_heating",
        resource_effects={"heat": 0.18, "gas": 0.16},
        capex_per_m2=160.0,
        capex_per_office=0.0,
    ),
    "fix_leaks": MeasureSpec(
        code="fix_leaks",
        resource_effects={"water": 0.35},
        capex_per_m2=0.0,
        capex_per_office=8500.0,
    ),
    "motion_sensors": MeasureSpec(
        code="motion_sensors",
        resource_effects={"electricity": 0.12},
        capex_per_m2=0.0,
        capex_per_office=9500.0,
    ),
    "pc_signage_schedule": MeasureSpec(
        code="pc_signage_schedule",
        resource_effects={"electricity": 0.14},
        capex_per_m2=0.0,
        capex_per_office=6000.0,
    ),
}

ANNUAL_MULTIPLIER: dict[str, int] = {
    "electricity": 12,
    "water": 12,
    "heat": 7,
    "gas": 7,
}


def simulate_what_if_math(
    baseline_monthly_by_resource: dict[str, float],
    total_area_m2: float,
    office_count: int,
    measures: WhatIfMeasures,
) -> WhatIfResponse:
    """Pure deterministic What-If calculation with non-overlapping savings formula."""
    coverages: dict[str, float] = {
        "led_upgrade": measures.led_upgrade / 100.0,
        "night_heating": measures.night_heating / 100.0,
        "fix_leaks": measures.fix_leaks / 100.0,
        "motion_sensors": measures.motion_sensors / 100.0,
        "pc_signage_schedule": measures.pc_signage_schedule / 100.0,
    }

    capex_total = 0.0
    for code, spec in MEASURE_SPECS.items():
        p_i = max(0.0, min(1.0, coverages[code]))
        measure_capex = spec.capex_per_m2 * total_area_m2 + spec.capex_per_office * office_count
        capex_total += measure_capex * p_i
    capex_total = round(capex_total, 2)

    by_resource: list[WhatIfResourceResult] = []
    total_baseline_year = 0.0
    total_saving_year = 0.0

    for res_type in ("electricity", "heat", "water", "gas"):
        monthly_cost = max(0.0, baseline_monthly_by_resource.get(res_type, 0.0))
        baseline_year = monthly_cost * ANNUAL_MULTIPLIER[res_type]

        factors = [
            1.0 - max(0.0, min(1.0, coverages[code])) * spec.resource_effects[res_type]
            for code, spec in MEASURE_SPECS.items()
            if res_type in spec.resource_effects
        ]
        k_total = 1.0 - math.prod(factors) if factors else 0.0
        # Guarantee savings strictly < 100%
        k_total = min(k_total, 0.9999)

        saving_year = round(baseline_year * k_total, 2)
        projected_year = round(max(0.0, baseline_year - saving_year), 2)
        res_saving_pct = round(k_total * 100.0, 2)

        total_baseline_year += baseline_year
        total_saving_year += saving_year

        by_resource.append(
            WhatIfResourceResult(
                resource_type=res_type,
                baseline_year_rub=round(baseline_year, 2),
                projected_year_rub=projected_year,
                saving_year_rub=saving_year,
                saving_pct=res_saving_pct,
            )
        )

    total_baseline_year = round(total_baseline_year, 2)
    total_saving_year = round(total_saving_year, 2)
    projected_total_year = round(max(0.0, total_baseline_year - total_saving_year), 2)
    overall_saving_pct = (
        round((total_saving_year / total_baseline_year) * 100.0, 2)
        if total_baseline_year > 0
        else 0.0
    )
    payback_months = (
        round(capex_total / (total_saving_year / 12.0), 1)
        if total_saving_year > 0
        else None
    )

    return WhatIfResponse(
        baseline_cost_year_rub=total_baseline_year,
        projected_cost_year_rub=projected_total_year,
        saving_year_rub=total_saving_year,
        saving_pct=overall_saving_pct,
        capex_rub=capex_total,
        payback_months=payback_months,
        fz261_achieved=overall_saving_pct >= 3.0,
        by_resource=by_resource,
    )


def run_what_if_simulation(db: Session, payload: WhatIfRequest) -> WhatIfResponse:
    """Resolve scoped baseline costs from DB and execute What-If simulation."""
    stmt = select(PostOffice)
    if payload.scope == "region" and payload.region_id is not None:
        stmt = stmt.where(PostOffice.region_id == payload.region_id)
    elif payload.scope == "office" and payload.post_office_id is not None:
        stmt = stmt.where(PostOffice.id == payload.post_office_id)

    offices = db.scalars(stmt).all()
    if not offices:
        return simulate_what_if_math({}, 0.0, 0, payload.measures)

    latest = db.execute(
        select(MeterReading.period_year, MeterReading.period_month)
        .order_by(MeterReading.period_year.desc(), MeterReading.period_month.desc())
        .limit(1)
    ).first()
    year, month = (int(latest[0]), int(latest[1])) if latest else (2026, 11)

    office_ids = [o.id for o in offices]
    meters_by_id = {
        m.id: m
        for m in db.scalars(
            select(Meter).where(Meter.post_office_id.in_(office_ids))
        ).all()
    }
    readings = db.scalars(
        select(MeterReading).where(
            MeterReading.post_office_id.in_(office_ids),
            MeterReading.period_year == year,
            MeterReading.period_month == month,
        )
    ).all()

    monthly_by_res: dict[str, float] = {
        "electricity": 0.0,
        "heat": 0.0,
        "water": 0.0,
        "gas": 0.0,
    }
    for r in readings:
        meter = meters_by_id.get(r.meter_id)
        if meter is not None and meter.resource_type in monthly_by_res:
            monthly_by_res[meter.resource_type] += float(r.cost_rub)

    total_area = sum(o.area_m2 for o in offices)
    return simulate_what_if_math(
        monthly_by_res, total_area, len(offices), payload.measures
    )
