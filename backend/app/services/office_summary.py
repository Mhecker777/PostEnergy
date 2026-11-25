from collections.abc import Sequence
from dataclasses import dataclass
import statistics

from sqlalchemy import Select, select
from sqlalchemy.orm import Session

from app.db.models.analytics import Anomaly, Recommendation
from app.db.models.geo import Region
from app.db.models.office import Meter, MeterReading, PostOffice
from app.db.models.user import User


ANOMALY_TITLES_RU: dict[str, str] = {
    "electric_overuse": "Перерасход электроэнергии",
    "water_leak": "Подозрение на протечку воды",
    "heat_overheat_gsop": "Перетоп сверх ГСОП",
    "gas_boiler_degradation": "Деградация газового котла",
    "verification_risk": "Риск просрочки поверки (261-ФЗ)",
}


@dataclass(frozen=True)
class ComputedOfficeSummary:
    """Aggregated operational KPI, class, and problem summary for a post office."""

    period_year: int
    period_month: int
    cost_rub_month: float
    cost_per_m2: float
    cost_per_visitor: float
    efficiency_class: str
    status: str
    is_safety_alert: bool
    open_anomalies_count: int
    top_problem_title: str | None
    potential_saving_rub_month: float


def _class_from_deviation(deviation_pct: float) -> str:
    if deviation_pct <= -30.0:
        return "A++"
    if deviation_pct <= -20.0:
        return "A+"
    if deviation_pct <= -10.0:
        return "A"
    if deviation_pct <= 5.0:
        return "B"
    if deviation_pct <= 15.0:
        return "C"
    if deviation_pct <= 30.0:
        return "D"
    return "E"


def apply_office_scope_filter(stmt: Select, user: User) -> Select:
    """Filter a PostOffice SQLAlchemy Select according to user RBAC scope."""
    if user.role in ("ops", "admin"):
        return stmt
    if user.role in ("staff", "manager"):
        if user.post_office_id is None:
            return stmt.where(PostOffice.id == -1)
        return stmt.where(PostOffice.id == user.post_office_id)
    if user.role == "regional":
        if user.region_id is None:
            return stmt.where(PostOffice.id == -1)
        return stmt.where(PostOffice.region_id == user.region_id)
    return stmt.where(PostOffice.id == -1)


def resolve_reporting_period(
    db: Session,
    period_year: int | None = None,
    period_month: int | None = None,
) -> tuple[int, int]:
    """Resolve requested or latest available reporting period (year, month)."""
    if period_year is not None and period_month is not None:
        return period_year, period_month

    latest = db.execute(
        select(MeterReading.period_year, MeterReading.period_month)
        .order_by(MeterReading.period_year.desc(), MeterReading.period_month.desc())
        .limit(1)
    ).first()
    if latest is not None:
        return int(latest[0]), int(latest[1])
    return 2026, 11


def compute_office_summaries(
    db: Session,
    offices: Sequence[PostOffice],
    *,
    period_year: int | None = None,
    period_month: int | None = None,
    resource_type: str | None = None,
) -> dict[int, ComputedOfficeSummary]:
    """Batch-compute KPI, efficiency class, and anomaly summaries for a list of offices."""
    if not offices:
        return {}

    year, month = resolve_reporting_period(db, period_year, period_month)
    office_ids = [o.id for o in offices]

    # Cluster medians across all offices of matching (office_type_code, heating_type)
    # so scoped single-office queries still get accurate network cluster benchmarks.
    all_offices = db.scalars(select(PostOffice)).all()
    all_office_ids = [o.id for o in all_offices]

    meters_by_id: dict[int, Meter] = {
        m.id: m
        for m in db.scalars(
            select(Meter).where(Meter.post_office_id.in_(all_office_ids))
        ).all()
    }

    readings_stmt = select(MeterReading).where(
        MeterReading.post_office_id.in_(all_office_ids),
        MeterReading.period_year == year,
        MeterReading.period_month == month,
    )
    cost_by_office: dict[int, float] = {}
    for reading in db.scalars(readings_stmt).all():
        if resource_type is not None:
            meter = meters_by_id.get(reading.meter_id)
            if meter is None or meter.resource_type != resource_type:
                continue
        cost_by_office[reading.post_office_id] = (
            cost_by_office.get(reading.post_office_id, 0.0) + float(reading.cost_rub)
        )

    cluster_costs: dict[tuple[str, str], list[float]] = {}
    for office in all_offices:
        total_cost = cost_by_office.get(office.id, 0.0)
        if total_cost > 0 and office.area_m2 > 0:
            cluster_costs.setdefault(
                (office.office_type_code, office.heating_type), []
            ).append(total_cost / office.area_m2)

    cluster_medians: dict[tuple[str, str], float] = {
        key: statistics.median(vals) for key, vals in cluster_costs.items() if vals
    }

    anom_stmt = select(Anomaly).where(
        Anomaly.post_office_id.in_(office_ids),
        Anomaly.period_year == year,
        Anomaly.period_month == month,
        Anomaly.status != "resolved",
    )
    if resource_type is not None:
        anom_stmt = anom_stmt.where(Anomaly.resource_type == resource_type)
    anomalies_by_office: dict[int, list[Anomaly]] = {}
    for anom in db.scalars(anom_stmt).all():
        anomalies_by_office.setdefault(anom.post_office_id, []).append(anom)

    rec_stmt = select(Recommendation).where(
        Recommendation.post_office_id.in_(office_ids),
        Recommendation.status.in_(("new", "in_progress")),
    )
    savings_by_office: dict[int, float] = {}
    for rec in db.scalars(rec_stmt).all():
        savings_by_office[rec.post_office_id] = (
            savings_by_office.get(rec.post_office_id, 0.0) + float(rec.saving_rub_month)
        )

    result: dict[int, ComputedOfficeSummary] = {}
    for office in offices:
        cost_month = round(cost_by_office.get(office.id, 0.0), 2)
        cost_per_m2 = round(cost_month / office.area_m2, 2) if office.area_m2 > 0 else 0.0
        cost_per_visitor = (
            round(cost_month / office.monthly_visitors, 2)
            if office.monthly_visitors > 0
            else 0.0
        )

        median = cluster_medians.get((office.office_type_code, office.heating_type))
        if median and median > 0 and cost_per_m2 > 0:
            dev_pct = ((cost_per_m2 - median) / median) * 100.0
            eff_class = _class_from_deviation(dev_pct)
        else:
            eff_class = "B"

        office_anoms = anomalies_by_office.get(office.id, [])
        if any(a.severity == "critical" for a in office_anoms):
            office_status = "critical"
        elif any(a.severity == "warning" for a in office_anoms):
            office_status = "warning"
        else:
            office_status = "ok"

        is_safety = any(a.is_safety_alert for a in office_anoms)
        top_title: str | None = None
        if office_anoms:
            top_anom = max(
                office_anoms,
                key=lambda a: (1 if a.severity == "critical" else 0, float(a.overpay_rub_month)),
            )
            base_title = ANOMALY_TITLES_RU.get(top_anom.anomaly_type, top_anom.anomaly_type)
            top_title = f"{base_title} ({top_anom.deviation_pct:+.1f}%)"

        result[office.id] = ComputedOfficeSummary(
            period_year=year,
            period_month=month,
            cost_rub_month=cost_month,
            cost_per_m2=cost_per_m2,
            cost_per_visitor=cost_per_visitor,
            efficiency_class=eff_class,
            status=office_status,
            is_safety_alert=is_safety,
            open_anomalies_count=len(office_anoms),
            top_problem_title=top_title,
            potential_saving_rub_month=round(savings_by_office.get(office.id, 0.0), 2),
        )

    return result


def get_regions_map(db: Session) -> dict[int, Region]:
    """Return mapping of region_id -> Region."""
    return {r.id: r for r in db.scalars(select(Region).order_by(Region.id.asc())).all()}
