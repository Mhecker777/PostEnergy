import statistics

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db.models.analytics import Anomaly, MaintenanceTask, Recommendation
from app.db.models.geo import Region, WeatherMonthly
from app.db.models.office import Meter, MeterReading, PostOffice
from app.schemas.analytics import (
    AnomalyOut,
    ClusterBenchmark,
    CompareOfficeRow,
    HrRatingItem,
    HrRatingResponse,
    MonthlySeriesPoint,
    NetworkAnalyticsResponse,
    NetworkKPIs,
    OfficeAnalyticsResponse,
    OfficeHighlightItem,
    OfficeKPIsDetail,
    RecommendationOut,
    RegionBreakdownItem,
    ResourceBreakdownItem,
)
from app.services.analytics_engine import (
    calc_deviation_pct,
    calc_efficiency_class,
    calc_hr_score,
)


def _resolve_period(
    db: Session,
    year: int | None,
    month: int | None,
) -> tuple[int, int]:
    if year is not None and month is not None:
        return year, month
    latest = db.execute(
        select(MeterReading.period_year, MeterReading.period_month)
        .order_by(MeterReading.period_year.desc(), MeterReading.period_month.desc())
        .limit(1)
    ).first()
    if latest is not None:
        return int(latest[0]), int(latest[1])
    return 2026, 11


def _build_monthly_series(
    readings: list[MeterReading],
    meters_by_id: dict[int, Meter],
    weather_by_key: dict[tuple[int, int, int], WeatherMonthly],
    offices_by_id: dict[int, PostOffice],
    *,
    ref_year: int,
    ref_month: int,
    normalize_gsop: bool,
) -> list[MonthlySeriesPoint]:
    buckets: dict[tuple[int, int], dict[str, float]] = {}

    for r in readings:
        meter = meters_by_id.get(r.meter_id)
        office = offices_by_id.get(r.post_office_id)
        if meter is None or office is None:
            continue

        res = meter.resource_type
        qty = float(r.consumption)
        cost = float(r.cost_rub)

        if normalize_gsop and res in ("heat", "gas"):
            w_cur = weather_by_key.get((office.region_id, r.period_year, r.period_month))
            w_ref = weather_by_key.get((office.region_id, ref_year, ref_month))
            if (
                w_cur is not None
                and w_ref is not None
                and w_cur.hdd_gsop > 0
                and w_ref.hdd_gsop > 0
            ):
                scale = w_ref.hdd_gsop / w_cur.hdd_gsop
                qty *= scale
                cost *= scale

        key = (r.period_year, r.period_month)
        bucket = buckets.setdefault(
            key,
            {
                "electricity_cost_rub": 0.0,
                "heat_cost_rub": 0.0,
                "water_cost_rub": 0.0,
                "gas_cost_rub": 0.0,
                "electricity_qty": 0.0,
                "heat_qty": 0.0,
                "water_qty": 0.0,
                "gas_qty": 0.0,
            },
        )
        if f"{res}_cost_rub" in bucket:
            bucket[f"{res}_cost_rub"] += cost
            bucket[f"{res}_qty"] += qty

    series: list[MonthlySeriesPoint] = []
    for y, m in sorted(buckets.keys()):
        b = buckets[(y, m)]
        total_cost = (
            b["electricity_cost_rub"]
            + b["heat_cost_rub"]
            + b["water_cost_rub"]
            + b["gas_cost_rub"]
        )
        series.append(
            MonthlySeriesPoint(
                period=f"{y}-{m:02d}",
                year=y,
                month=m,
                electricity_cost_rub=round(b["electricity_cost_rub"], 2),
                heat_cost_rub=round(b["heat_cost_rub"], 2),
                water_cost_rub=round(b["water_cost_rub"], 2),
                gas_cost_rub=round(b["gas_cost_rub"], 2),
                total_cost_rub=round(total_cost, 2),
                electricity_qty=round(b["electricity_qty"], 3),
                heat_qty=round(b["heat_qty"], 3),
                water_qty=round(b["water_qty"], 3),
                gas_qty=round(b["gas_qty"], 3),
            )
        )
    return series


def _compute_office_classes_and_yoy(
    offices: list[PostOffice],
    readings: list[MeterReading],
    meters_by_id: dict[int, Meter],
    weather_by_key: dict[tuple[int, int, int], WeatherMonthly],
    year: int,
    month: int,
) -> tuple[
    dict[int, float],
    dict[int, float],
    dict[int, dict[str, float]],
    dict[int, float],
    dict[int, str],
    dict[tuple[str, str], float],
]:
    cur_cost: dict[int, float] = {}
    yoy_cost: dict[int, float] = {}
    cur_qty_by_res: dict[int, dict[str, float]] = {}
    yoy_qty_by_res: dict[int, dict[str, float]] = {}
    offices_by_id = {o.id: o for o in offices}

    for r in readings:
        meter = meters_by_id.get(r.meter_id)
        if meter is None:
            continue
        if r.period_year == year and r.period_month == month:
            cur_cost[r.post_office_id] = cur_cost.get(r.post_office_id, 0.0) + float(
                r.cost_rub
            )
            res_map = cur_qty_by_res.setdefault(r.post_office_id, {})
            res_map[meter.resource_type] = res_map.get(meter.resource_type, 0.0) + float(
                r.consumption
            )
        elif r.period_year == year - 1 and r.period_month == month:
            yoy_cost[r.post_office_id] = yoy_cost.get(r.post_office_id, 0.0) + float(
                r.cost_rub
            )
            res_map = yoy_qty_by_res.setdefault(r.post_office_id, {})
            res_map[meter.resource_type] = res_map.get(meter.resource_type, 0.0) + float(
                r.consumption
            )

    cluster_costs: dict[tuple[str, str], list[float]] = {}
    for o in offices:
        c = cur_cost.get(o.id, 0.0)
        if c > 0 and o.area_m2 > 0:
            cluster_costs.setdefault((o.office_type_code, o.heating_type), []).append(
                c / o.area_m2
            )
    cluster_medians = {
        k: statistics.median(v) for k, v in cluster_costs.items() if v
    }

    eff_classes: dict[int, str] = {}
    yoy_delta_by_office: dict[int, float] = {}
    for o in offices:
        c = cur_cost.get(o.id, 0.0)
        c_m2 = c / o.area_m2 if o.area_m2 > 0 else 0.0
        med = cluster_medians.get((o.office_type_code, o.heating_type))
        if med and med > 0 and c_m2 > 0:
            eff_classes[o.id] = calc_efficiency_class(calc_deviation_pct(c_m2, med))
        else:
            eff_classes[o.id] = "B"

        # Weather-normalized YoY delta when heating HDD differs
        cur_elec = cur_qty_by_res.get(o.id, {}).get("electricity", 0.0)
        yoy_elec = yoy_qty_by_res.get(o.id, {}).get("electricity", 0.0)
        office_cur = cur_cost.get(o.id, 0.0)
        office_yoy = yoy_cost.get(o.id, 0.0)
        w_cur = weather_by_key.get((o.region_id, year, month))
        w_yoy = weather_by_key.get((o.region_id, year - 1, month))
        if (
            w_cur is not None
            and w_yoy is not None
            and w_cur.hdd_gsop > 0
            and w_yoy.hdd_gsop > 0
            and office_yoy > 0
        ):
            # Compare weather-adjusted total cost
            heat_cur = cur_qty_by_res.get(o.id, {}).get("heat", 0.0)
            heat_yoy = yoy_qty_by_res.get(o.id, {}).get("heat", 0.0)
            if heat_yoy > 0 and heat_cur > 0:
                norm_ratio = (heat_cur / w_cur.hdd_gsop) / (heat_yoy / w_yoy.hdd_gsop)
                elec_ratio = (cur_elec / yoy_elec) if yoy_elec > 0 else 1.0
                yoy_delta_by_office[o.id] = round(
                    ((0.5 * elec_ratio + 0.5 * norm_ratio) - 1.0) * 100.0, 2
                )
            elif yoy_elec > 0:
                yoy_delta_by_office[o.id] = calc_deviation_pct(cur_elec, yoy_elec)
            else:
                yoy_delta_by_office[o.id] = calc_deviation_pct(office_cur, office_yoy)
        elif office_yoy > 0:
            yoy_delta_by_office[o.id] = calc_deviation_pct(office_cur, office_yoy)
        else:
            yoy_delta_by_office[o.id] = 0.0

    del offices_by_id
    return (
        cur_cost,
        yoy_cost,
        cur_qty_by_res,
        yoy_delta_by_office,
        eff_classes,
        cluster_medians,
    )


def build_network_analytics(
    db: Session,
    *,
    year: int | None = None,
    month: int | None = None,
    region_id: int | None = None,
    normalize_gsop: bool = False,
) -> NetworkAnalyticsResponse:
    ref_year, ref_month = _resolve_period(db, year, month)

    all_offices = db.scalars(select(PostOffice).order_by(PostOffice.id.asc())).all()
    scoped_offices = (
        [o for o in all_offices if o.region_id == region_id]
        if region_id is not None
        else list(all_offices)
    )
    scoped_ids = {o.id for o in scoped_offices}
    offices_by_id = {o.id: o for o in scoped_offices}

    regions = db.scalars(select(Region).order_by(Region.id.asc())).all()
    regions_by_id = {r.id: r for r in regions}
    weather_by_key = {
        (w.region_id, w.year, w.month): w
        for w in db.scalars(select(WeatherMonthly)).all()
    }
    meters_by_id = {m.id: m for m in db.scalars(select(Meter)).all()}

    all_readings = db.scalars(select(MeterReading)).all()
    scoped_readings = [r for r in all_readings if r.post_office_id in scoped_ids]

    (
        cur_cost,
        yoy_cost,
        cur_qty_by_res,
        yoy_delta_by_office,
        eff_classes,
        _,
    ) = _compute_office_classes_and_yoy(
        all_offices, all_readings, meters_by_id, weather_by_key, ref_year, ref_month
    )

    total_cost = round(sum(cur_cost.get(oid, 0.0) for oid in scoped_ids), 2)
    total_yoy_cost = sum(yoy_cost.get(oid, 0.0) for oid in scoped_ids)
    total_area = sum(o.area_m2 for o in scoped_offices)
    total_visitors = sum(o.monthly_visitors for o in scoped_offices)

    cost_per_m2 = round(total_cost / total_area, 2) if total_area > 0 else 0.0
    cost_per_visitor = (
        round(total_cost / total_visitors, 2) if total_visitors > 0 else 0.0
    )

    # 261-FZ normalized YoY progress across scoped offices
    yoy_deltas = [
        yoy_delta_by_office.get(oid, 0.0)
        for oid in scoped_ids
        if yoy_cost.get(oid, 0.0) > 0
    ]
    fz261_actual = round(statistics.mean(yoy_deltas), 2) if yoy_deltas else 0.0
    yoy_delta_pct = (
        calc_deviation_pct(total_cost, total_yoy_cost)
        if total_yoy_cost > 0
        else 0.0
    )

    open_anoms = db.scalars(
        select(Anomaly).where(
            Anomaly.post_office_id.in_(scoped_ids) if scoped_ids else False,
            Anomaly.status != "resolved",
        )
    ).all()
    anoms_by_office: dict[int, list[Anomaly]] = {}
    for a in open_anoms:
        anoms_by_office.setdefault(a.post_office_id, []).append(a)
    safety_alerts_count = sum(1 for a in open_anoms if a.is_safety_alert)

    active_recs = db.scalars(
        select(Recommendation).where(
            Recommendation.post_office_id.in_(scoped_ids) if scoped_ids else False,
            Recommendation.status.in_(("new", "in_progress")),
        )
    ).all()
    saving_month_by_office: dict[int, float] = {}
    potential_saving_year = 0.0
    for rec in active_recs:
        saving_month_by_office[rec.post_office_id] = (
            saving_month_by_office.get(rec.post_office_id, 0.0)
            + float(rec.saving_rub_month)
        )
        potential_saving_year += float(rec.saving_rub_year)
    potential_saving_year = round(potential_saving_year, 2)

    monthly_series = _build_monthly_series(
        scoped_readings,
        meters_by_id,
        weather_by_key,
        offices_by_id,
        ref_year=ref_year,
        ref_month=ref_month,
        normalize_gsop=normalize_gsop,
    )

    # Resource breakdown for ref_year/ref_month
    res_cost_map: dict[str, float] = {
        "electricity": 0.0,
        "heat": 0.0,
        "water": 0.0,
        "gas": 0.0,
    }
    res_qty_map: dict[str, float] = {
        "electricity": 0.0,
        "heat": 0.0,
        "water": 0.0,
        "gas": 0.0,
    }
    for r in scoped_readings:
        if r.period_year == ref_year and r.period_month == ref_month:
            meter = meters_by_id.get(r.meter_id)
            if meter is not None and meter.resource_type in res_cost_map:
                res_cost_map[meter.resource_type] += float(r.cost_rub)
                res_qty_map[meter.resource_type] += float(r.consumption)

    resource_breakdown = [
        ResourceBreakdownItem(
            resource_type=res,
            cost_rub=round(res_cost_map[res], 2),
            consumption=round(res_qty_map[res], 3),
            share_pct=(
                round((res_cost_map[res] / total_cost) * 100.0, 1)
                if total_cost > 0
                else 0.0
            ),
        )
        for res in ("electricity", "heat", "water", "gas")
    ]

    region_breakdown: list[RegionBreakdownItem] = []
    for reg in regions:
        if region_id is not None and reg.id != region_id:
            continue
        reg_offices = [o for o in scoped_offices if o.region_id == reg.id]
        reg_cost = round(sum(cur_cost.get(o.id, 0.0) for o in reg_offices), 2)
        reg_area = sum(o.area_m2 for o in reg_offices)
        reg_anoms = sum(len(anoms_by_office.get(o.id, [])) for o in reg_offices)
        region_breakdown.append(
            RegionBreakdownItem(
                region_id=reg.id,
                region_code=reg.code,
                region_name=reg.name,
                offices_count=len(reg_offices),
                total_cost_rub=reg_cost,
                cost_per_m2=round(reg_cost / reg_area, 2) if reg_area > 0 else 0.0,
                open_anomalies=reg_anoms,
            )
        )

    highlights: list[OfficeHighlightItem] = []
    for o in scoped_offices:
        reg = regions_by_id.get(o.region_id)
        c_m2 = round(cur_cost.get(o.id, 0.0) / o.area_m2, 2) if o.area_m2 > 0 else 0.0
        highlights.append(
            OfficeHighlightItem(
                post_office_id=o.id,
                postal_code=o.postal_code,
                name=o.name,
                region_name=reg.name if reg else "",
                efficiency_class=eff_classes.get(o.id, "B"),
                cost_per_m2=c_m2,
                yoy_delta_pct=yoy_delta_by_office.get(o.id, 0.0),
                open_anomalies=len(anoms_by_office.get(o.id, [])),
                potential_saving_rub_month=round(
                    saving_month_by_office.get(o.id, 0.0), 2
                ),
            )
        )

    top_problem = sorted(
        highlights,
        key=lambda item: (
            -item.open_anomalies,
            -item.potential_saving_rub_month,
            -item.cost_per_m2,
        ),
    )[:5]

    class_order = {"A++": 0, "A+": 1, "A": 2, "B": 3, "C": 4, "D": 5, "E": 6}
    top_green = sorted(
        highlights,
        key=lambda item: (
            item.open_anomalies,
            class_order.get(item.efficiency_class, 3),
            item.yoy_delta_pct,
            item.cost_per_m2,
        ),
    )[:5]

    del cur_qty_by_res
    return NetworkAnalyticsResponse(
        kpis=NetworkKPIs(
            total_cost_rub=total_cost,
            yoy_delta_pct=yoy_delta_pct,
            cost_per_m2=cost_per_m2,
            cost_per_visitor=cost_per_visitor,
            fz261_target_pct=-3.0,
            fz261_actual_pct=fz261_actual,
            fz261_on_track=fz261_actual <= -3.0,
            open_anomalies=len(open_anoms),
            safety_alerts=safety_alerts_count,
            potential_saving_rub_year=potential_saving_year,
        ),
        monthly_series=monthly_series,
        resource_breakdown=resource_breakdown,
        region_breakdown=region_breakdown,
        top_problem_offices=top_problem,
        top_green_offices=top_green,
    )


def build_office_analytics(
    db: Session,
    office: PostOffice,
    *,
    year: int | None = None,
    month: int | None = None,
    normalize_gsop: bool = False,
) -> OfficeAnalyticsResponse:
    ref_year, ref_month = _resolve_period(db, year, month)
    all_offices = db.scalars(select(PostOffice)).all()
    all_readings = db.scalars(select(MeterReading)).all()
    meters_by_id = {m.id: m for m in db.scalars(select(Meter)).all()}
    weather_by_key = {
        (w.region_id, w.year, w.month): w
        for w in db.scalars(select(WeatherMonthly)).all()
    }

    (
        cur_cost,
        _,
        cur_qty_by_res,
        yoy_delta_by_office,
        eff_classes,
        cluster_medians,
    ) = _compute_office_classes_and_yoy(
        all_offices, all_readings, meters_by_id, weather_by_key, ref_year, ref_month
    )

    office_cost = round(cur_cost.get(office.id, 0.0), 2)
    cost_per_m2 = round(office_cost / office.area_m2, 2) if office.area_m2 > 0 else 0.0
    cost_per_visitor = (
        round(office_cost / office.monthly_visitors, 2)
        if office.monthly_visitors > 0
        else 0.0
    )

    qty_map = cur_qty_by_res.get(office.id, {})
    elec_per_m2 = (
        round(qty_map.get("electricity", 0.0) / office.area_m2, 3)
        if office.area_m2 > 0
        else 0.0
    )

    w_cur = weather_by_key.get((office.region_id, ref_year, ref_month))
    w_yoy = weather_by_key.get((office.region_id, ref_year - 1, ref_month))
    heat_qty = qty_map.get("heat", 0.0)
    heat_per_m2_gsop = (
        round(heat_qty / (office.area_m2 * w_cur.hdd_gsop), 6)
        if (w_cur is not None and w_cur.hdd_gsop > 0 and office.area_m2 > 0)
        else 0.0
    )

    office_anoms = db.scalars(
        select(Anomaly)
        .where(Anomaly.post_office_id == office.id)
        .order_by(Anomaly.period_year.desc(), Anomaly.period_month.desc(), Anomaly.id.desc())
    ).all()
    office_recs = db.scalars(
        select(Recommendation)
        .where(Recommendation.post_office_id == office.id)
        .order_by(Recommendation.saving_rub_year.desc(), Recommendation.id.desc())
    ).all()

    open_anoms = [a for a in office_anoms if a.status != "resolved"]
    heat_anom = next(
        (a for a in open_anoms if a.anomaly_type == "heat_overheat_gsop"), None
    )
    if heat_anom is not None:
        gsop_verdict = (
            f"Выявлен перетоп сверх ГСОП (+{heat_anom.deviation_pct:.1f}% к базовому E_climate). "
            f"{heat_anom.explanation_text}"
        )
    elif w_cur is not None and w_yoy is not None:
        temp_diff = w_cur.avg_temp_c - w_yoy.avg_temp_c
        gsop_verdict = (
            f"Средняя температура {w_cur.avg_temp_c:+.1f} °C (ГСОП {w_cur.hdd_gsop:.0f}) "
            f"против {w_yoy.avg_temp_c:+.1f} °C год назад (Δ {temp_diff:+.1f} °C). "
            "Погодонормализованный расход на ГСОП находится в пределах нормы — перетопа нет."
        )
    else:
        gsop_verdict = "Погодная нормализация по ГСОП в пределах нормы."

    office_readings = [r for r in all_readings if r.post_office_id == office.id]
    monthly_series = _build_monthly_series(
        office_readings,
        meters_by_id,
        weather_by_key,
        {office.id: office},
        ref_year=ref_year,
        ref_month=ref_month,
        normalize_gsop=normalize_gsop,
    )

    cluster_median = round(
        cluster_medians.get((office.office_type_code, office.heating_type), cost_per_m2),
        2,
    )
    cluster_dev = calc_deviation_pct(cost_per_m2, cluster_median)

    return OfficeAnalyticsResponse(
        office_kpis=OfficeKPIsDetail(
            period_year=ref_year,
            period_month=ref_month,
            total_cost_rub=office_cost,
            yoy_delta_pct=yoy_delta_by_office.get(office.id, 0.0),
            cost_per_m2=cost_per_m2,
            cost_per_visitor=cost_per_visitor,
            electricity_per_m2=elec_per_m2,
            heat_per_m2_gsop=heat_per_m2_gsop,
            open_anomalies_count=len(open_anoms),
        ),
        efficiency_class=eff_classes.get(office.id, "B"),
        gsop_verdict_text=gsop_verdict,
        monthly_series_by_resource=monthly_series,
        cluster_benchmark=ClusterBenchmark(
            cluster_label=f"{office.office_type_code} / {office.heating_type}",
            office_cost_per_m2=cost_per_m2,
            cluster_median_cost_per_m2=cluster_median,
            deviation_pct=cluster_dev,
        ),
        anomalies=[
            AnomalyOut(
                id=a.id,
                post_office_id=a.post_office_id,
                postal_code=office.postal_code,
                post_office_name=office.name,
                resource_type=a.resource_type,
                period_year=a.period_year,
                period_month=a.period_month,
                anomaly_type=a.anomaly_type,
                severity=a.severity,
                is_safety_alert=a.is_safety_alert,
                actual_value=a.actual_value,
                baseline_value=a.baseline_value,
                deviation_pct=a.deviation_pct,
                overpay_rub_month=round(float(a.overpay_rub_month), 2),
                explanation_text=a.explanation_text,
                norm_ref=a.norm_ref,
                status=a.status,
                created_at=a.created_at,
            )
            for a in office_anoms
        ],
        recommendations=[
            RecommendationOut(
                id=r.id,
                post_office_id=r.post_office_id,
                postal_code=office.postal_code,
                post_office_name=office.name,
                anomaly_id=r.anomaly_id,
                measure_code=r.measure_code,
                title=r.title,
                explanation_text=r.explanation_text,
                action_steps_json=list(r.action_steps_json or []),
                saving_rub_month=round(float(r.saving_rub_month), 2),
                saving_rub_year=round(float(r.saving_rub_year), 2),
                capex_rub=round(float(r.capex_rub), 2),
                payback_months=r.payback_months,
                norm_ref=r.norm_ref,
                status=r.status,
                created_at=r.created_at,
            )
            for r in office_recs
        ],
    )


def build_compare_table(
    db: Session,
    *,
    region_id: int | None = None,
    office_type_code: str | None = None,
    year: int | None = None,
    month: int | None = None,
) -> list[CompareOfficeRow]:
    ref_year, ref_month = _resolve_period(db, year, month)
    all_offices = db.scalars(select(PostOffice).order_by(PostOffice.postal_code.asc())).all()
    all_readings = db.scalars(select(MeterReading)).all()
    meters_by_id = {m.id: m for m in db.scalars(select(Meter)).all()}
    regions_by_id = {r.id: r for r in db.scalars(select(Region)).all()}
    weather_by_key = {
        (w.region_id, w.year, w.month): w
        for w in db.scalars(select(WeatherMonthly)).all()
    }

    (
        cur_cost,
        _,
        cur_qty_by_res,
        yoy_delta_by_office,
        eff_classes,
        _,
    ) = _compute_office_classes_and_yoy(
        all_offices, all_readings, meters_by_id, weather_by_key, ref_year, ref_month
    )

    rows: list[CompareOfficeRow] = []
    for o in all_offices:
        if region_id is not None and o.region_id != region_id:
            continue
        if office_type_code and o.office_type_code != office_type_code:
            continue

        total_cost = round(cur_cost.get(o.id, 0.0), 2)
        c_m2 = round(total_cost / o.area_m2, 2) if o.area_m2 > 0 else 0.0
        c_vis = round(total_cost / o.monthly_visitors, 2) if o.monthly_visitors > 0 else 0.0
        qty_map = cur_qty_by_res.get(o.id, {})
        e_m2 = round(qty_map.get("electricity", 0.0) / o.area_m2, 3) if o.area_m2 > 0 else 0.0
        w_cur = weather_by_key.get((o.region_id, ref_year, ref_month))
        h_gsop = (
            round(qty_map.get("heat", 0.0) / (o.area_m2 * w_cur.hdd_gsop), 6)
            if (w_cur is not None and w_cur.hdd_gsop > 0 and o.area_m2 > 0)
            else 0.0
        )
        reg = regions_by_id.get(o.region_id)

        rows.append(
            CompareOfficeRow(
                post_office_id=o.id,
                postal_code=o.postal_code,
                name=o.name,
                region_id=o.region_id,
                region_name=reg.name if reg else "",
                office_type_code=o.office_type_code,
                heating_type=o.heating_type,
                area_m2=o.area_m2,
                efficiency_class=eff_classes.get(o.id, "B"),
                electricity_per_m2=e_m2,
                heat_per_m2_gsop=h_gsop,
                cost_per_m2=c_m2,
                cost_per_visitor=c_vis,
                yoy_delta_pct=yoy_delta_by_office.get(o.id, 0.0),
                total_cost_rub=total_cost,
            )
        )
    return rows


def build_hr_rating(
    db: Session,
    *,
    region_id: int | None = None,
) -> HrRatingResponse:
    ref_year, ref_month = _resolve_period(db, None, None)
    all_offices = db.scalars(select(PostOffice).order_by(PostOffice.id.asc())).all()
    scoped_offices = (
        [o for o in all_offices if o.region_id == region_id]
        if region_id is not None
        else list(all_offices)
    )
    all_readings = db.scalars(select(MeterReading)).all()
    meters_by_id = {m.id: m for m in db.scalars(select(Meter)).all()}
    regions_by_id = {r.id: r for r in db.scalars(select(Region)).all()}
    weather_by_key = {
        (w.region_id, w.year, w.month): w
        for w in db.scalars(select(WeatherMonthly)).all()
    }

    (
        cur_cost,
        _,
        _,
        yoy_delta_by_office,
        eff_classes,
        cluster_medians,
    ) = _compute_office_classes_and_yoy(
        all_offices, all_readings, meters_by_id, weather_by_key, ref_year, ref_month
    )

    open_anoms_by_office: dict[int, list[Anomaly]] = {}
    for a in db.scalars(select(Anomaly).where(Anomaly.status != "resolved")).all():
        open_anoms_by_office.setdefault(a.post_office_id, []).append(a)

    tasks_by_office: dict[int, list[MaintenanceTask]] = {}
    for t in db.scalars(select(MaintenanceTask)).all():
        tasks_by_office.setdefault(t.post_office_id, []).append(t)

    readings_by_office: dict[int, list[MeterReading]] = {}
    for r in all_readings:
        readings_by_office.setdefault(r.post_office_id, []).append(r)

    scored: list[HrRatingItem] = []
    for o in scoped_offices:
        c_m2 = cur_cost.get(o.id, 0.0) / o.area_m2 if o.area_m2 > 0 else 0.0
        med = cluster_medians.get((o.office_type_code, o.heating_type), c_m2)
        cluster_dev = calc_deviation_pct(c_m2, med) if med > 0 else 0.0
        yoy_delta = yoy_delta_by_office.get(o.id, 0.0)
        office_anoms = open_anoms_by_office.get(o.id, [])

        # Energy score (50% weight)
        energy_raw = 78.0 - cluster_dev * 0.7 - yoy_delta * 0.6 - len(office_anoms) * 10.0
        energy_score = round(max(5.0, min(100.0, energy_raw)), 2)

        # SLA score (30% weight)
        o_tasks = tasks_by_office.get(o.id, [])
        if o_tasks:
            done_cnt = sum(1 for t in o_tasks if t.status == "done")
            overdue_cnt = sum(1 for t in o_tasks if t.status == "overdue")
            # Active tasks not overdue don't penalize SLA as severely as overdue ones
            non_overdue_ratio = (len(o_tasks) - overdue_cnt) / len(o_tasks)
            sla_raw = (done_cnt / len(o_tasks)) * 45.0 + non_overdue_ratio * 55.0 - overdue_cnt * 15.0
            sla_score = round(max(10.0, min(100.0, sla_raw)), 2)
        else:
            sla_score = 80.0

        # Discipline score (20% weight)
        o_readings = readings_by_office.get(o.id, [])
        verif_risks = sum(
            1 for a in office_anoms if a.anomaly_type == "verification_risk"
        )
        if o_readings:
            ok_cnt = sum(1 for r in o_readings if r.validation_status == "ok")
            disc_raw = (ok_cnt / len(o_readings)) * 100.0 - verif_risks * 18.0
            discipline_score = round(max(10.0, min(100.0, disc_raw)), 2)
        else:
            discipline_score = 50.0

        total_score = calc_hr_score(energy_score, sla_score, discipline_score)
        reg = regions_by_id.get(o.region_id)

        scored.append(
            HrRatingItem(
                rank=0,
                post_office_id=o.id,
                postal_code=o.postal_code,
                name=o.name,
                region_name=reg.name if reg else "",
                efficiency_class=eff_classes.get(o.id, "B"),
                total_score=total_score,
                energy_score=energy_score,
                sla_score=sla_score,
                discipline_score=discipline_score,
                yoy_energy_delta_pct=yoy_delta,
            )
        )

    scored.sort(key=lambda item: (-item.total_score, -item.energy_score, item.postal_code))
    for idx, item in enumerate(scored, start=1):
        item.rank = idx

    saved_hours = round(len(scoped_offices) * 1.6, 1)
    return HrRatingResponse(
        saved_staff_hours_month=saved_hours,
        ranking=scored,
    )
