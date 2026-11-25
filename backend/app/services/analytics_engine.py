import calendar
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import date
from decimal import Decimal
import statistics

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db.models.analytics import Anomaly, Recommendation
from app.db.models.geo import Tariff, WeatherMonthly
from app.db.models.office import Meter, MeterReading, PostOffice


HEATING_TEMP_THRESHOLD_C = 12.0
BASE_INDOOR_TEMP_C = 20.0
VERIFICATION_RISK_DAYS = 30
HEATING_SEASON_MONTHS = 7
FULL_YEAR_MONTHS = 12

RESOURCE_LABELS_RU: dict[str, str] = {
    "heat": "Теплоснабжение",
    "electricity": "Электроэнергия",
    "water": "Водоснабжение",
    "gas": "Газоснабжение",
}


@dataclass(frozen=True)
class UnitMetrics:
    """Energy Performance Indicators (EnPI) for a post office resource."""

    e_m2: float
    c_m2: float
    e_visitor: float
    c_visitor: float


@dataclass(frozen=True)
class AnomalyCandidate:
    """Deterministic anomaly detection output prior to persistence."""

    resource_type: str
    anomaly_type: str
    severity: str
    is_safety_alert: bool
    actual_value: float
    baseline_value: float
    deviation_pct: float
    overpay_rub_month: Decimal
    explanation_text: str
    norm_ref: str


@dataclass(frozen=True)
class RecommendationCandidate:
    """Deterministic recommendation linked to a detected anomaly."""

    measure_code: str
    title: str
    explanation_text: str
    action_steps_json: list[str]
    saving_rub_month: Decimal
    saving_rub_year: Decimal
    capex_rub: Decimal
    payback_months: float | None
    norm_ref: str


def calc_hdd_gsop(avg_temp_c: float, days_in_month: int) -> float:
    """Calculate heating degree days (ГСОП) for a month."""
    if days_in_month <= 0:
        return 0.0
    return round(max(0.0, BASE_INDOOR_TEMP_C - avg_temp_c) * days_in_month, 2)


def is_heating_month(avg_temp_c: float) -> bool:
    """Return True when outdoor temperature requires heating normalization (< 12 °C)."""
    return avg_temp_c < HEATING_TEMP_THRESHOLD_C


def calc_e_climate(
    consumption: float,
    area_m2: float,
    hdd_gsop: float,
    avg_temp_c: float | None = None,
) -> float | None:
    """Calculate weather-normalized EnPI E_climate = Q / (area_m2 * hdd_gsop)."""
    if avg_temp_c is not None and not is_heating_month(avg_temp_c):
        return None
    if area_m2 <= 0 or hdd_gsop <= 0:
        return None
    return consumption / (area_m2 * hdd_gsop)


def calc_unit_metrics(
    consumption: float,
    cost: float,
    area_m2: float,
    visitors: int,
) -> UnitMetrics:
    """Calculate specific energy performance indicators (EnPI) per m² and visitor."""
    e_m2 = round(consumption / area_m2, 3) if area_m2 > 0 else 0.0
    c_m2 = round(cost / area_m2, 2) if area_m2 > 0 else 0.0
    e_visitor = round(consumption / visitors, 3) if visitors > 0 else 0.0
    c_visitor = round(cost / visitors, 2) if visitors > 0 else 0.0
    return UnitMetrics(
        e_m2=e_m2,
        c_m2=c_m2,
        e_visitor=e_visitor,
        c_visitor=c_visitor,
    )


def calc_baseline_enb(
    yoy_value: float | None,
    cluster_values: Sequence[float],
) -> float | None:
    """Resolve ISO 50001 EnB baseline: YoY same-month value first, else cluster median."""
    if yoy_value is not None and yoy_value > 0:
        return float(yoy_value)
    positive_cluster = [float(v) for v in cluster_values if v > 0]
    if not positive_cluster:
        return None
    return float(statistics.median(positive_cluster))


def calc_deviation_pct(actual: float, baseline: float | None) -> float:
    """Calculate percentage deviation ((actual - baseline) / baseline) * 100."""
    if baseline is None or baseline <= 0:
        return 0.0
    return round(((actual - baseline) / baseline) * 100.0, 2)


def calc_efficiency_class(deviation_pct: float) -> str:
    """Map cost/m² deviation percentage from cluster median to A++..E class."""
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


def calc_hr_score(
    energy_score: float,
    sla_score: float,
    discipline_score: float,
) -> float:
    """Compute composite Green Office HR rating score (50% energy, 30% SLA, 20% discipline)."""
    e_clamped = max(0.0, min(100.0, energy_score))
    s_clamped = max(0.0, min(100.0, sla_score))
    d_clamped = max(0.0, min(100.0, discipline_score))
    return round(0.50 * e_clamped + 0.30 * s_clamped + 0.20 * d_clamped, 2)


def _to_rub(value: float) -> Decimal:
    return Decimal(str(round(max(0.0, value), 2)))


def detect_electric_overuse(
    actual_q: float,
    area_m2: float,
    baseline_e_m2: float | None,
    rate_rub: float,
) -> AnomalyCandidate | None:
    """Rule 1: Electricity EnPI (kWh/m²) exceeds baseline by >15% (>40% -> safety alert)."""
    if area_m2 <= 0 or baseline_e_m2 is None or baseline_e_m2 <= 0:
        return None
    actual_e_m2 = actual_q / area_m2
    deviation_pct = calc_deviation_pct(actual_e_m2, baseline_e_m2)
    if deviation_pct <= 15.0:
        return None

    severity = "critical" if deviation_pct > 25.0 else "warning"
    is_safety_alert = deviation_pct > 40.0
    q_base = baseline_e_m2 * area_m2
    overpay = _to_rub((actual_q - q_base) * rate_rub)

    safety_note = (
        " Зафиксирован аварийный скачок нагрузки (>40%), требуется проверка электрощита."
        if is_safety_alert
        else ""
    )
    explanation = (
        f"Удельное потребление электроэнергии составило {actual_e_m2:.2f} кВт·ч/м², "
        f"что на {deviation_pct:.1f}% выше базовой линии EnB ({baseline_e_m2:.2f} кВт·ч/м²). "
        f"Оценочная переплата — {float(overpay):.0f} ₽/мес.{safety_note} "
        "Основание: 261-ФЗ (требования энергоэффективности) и ГОСТ Р ИСО 50001 (контроль EnPI/EnB)."
    )
    return AnomalyCandidate(
        resource_type="electricity",
        anomaly_type="electric_overuse",
        severity=severity,
        is_safety_alert=is_safety_alert,
        actual_value=round(actual_e_m2, 4),
        baseline_value=round(baseline_e_m2, 4),
        deviation_pct=deviation_pct,
        overpay_rub_month=overpay,
        explanation_text=explanation,
        norm_ref="261-ФЗ; ГОСТ Р ИСО 50001 (EnPI/EnB)",
    )


def detect_water_leak(
    actual_q: float,
    avg_6m_q: float | None,
    rate_rub: float,
) -> AnomalyCandidate | None:
    """Rule 2: Water consumption exceeds 6-month average by >50% (>100% -> safety alert)."""
    if avg_6m_q is None or avg_6m_q <= 0:
        return None
    deviation_pct = calc_deviation_pct(actual_q, avg_6m_q)
    if deviation_pct <= 50.0:
        return None

    severity = "critical" if deviation_pct > 100.0 else "warning"
    is_safety_alert = severity == "critical"
    ratio = actual_q / avg_6m_q
    overpay = _to_rub((actual_q - avg_6m_q) * rate_rub)

    explanation = (
        f"Расход холодной/горячей воды ({actual_q:.2f} м³) в {ratio:.1f}× превышает "
        f"средний уровень за последние 6 месяцев ({avg_6m_q:.2f} м³, +{deviation_pct:.1f}%). "
        f"Высокий риск скрытой протечки или неисправности сантехники, переплата — {float(overpay):.0f} ₽/мес. "
        "Основание: 261-ФЗ и ГОСТ Р ИСО 50001 (оперативный мониторинг отклонений)."
    )
    return AnomalyCandidate(
        resource_type="water",
        anomaly_type="water_leak",
        severity=severity,
        is_safety_alert=is_safety_alert,
        actual_value=round(actual_q, 3),
        baseline_value=round(avg_6m_q, 3),
        deviation_pct=deviation_pct,
        overpay_rub_month=overpay,
        explanation_text=explanation,
        norm_ref="261-ФЗ; ГОСТ Р ИСО 50001",
    )


def detect_heat_overheat_gsop(
    actual_q: float,
    area_m2: float,
    hdd_gsop: float,
    avg_temp_c: float,
    baseline_e_climate: float | None,
    rate_rub: float,
) -> AnomalyCandidate | None:
    """Rule 3: Weather-normalized heat consumption E_climate exceeds baseline by >15%."""
    if not is_heating_month(avg_temp_c):
        return None
    e_climate = calc_e_climate(actual_q, area_m2, hdd_gsop, avg_temp_c)
    if e_climate is None or baseline_e_climate is None or baseline_e_climate <= 0:
        return None

    deviation_pct = calc_deviation_pct(e_climate, baseline_e_climate)
    if deviation_pct <= 15.0:
        return None

    severity = "critical" if deviation_pct > 25.0 else "warning"
    overpay = _to_rub((e_climate - baseline_e_climate) * area_m2 * hdd_gsop * rate_rub)

    explanation = (
        f"Погодонормализованный расход тепла E_climate={e_climate:.6f} Гкал/(м²·ГСОП) "
        f"при ГСОП={hdd_gsop:.0f} (ср. темп. {avg_temp_c:+.1f} °C) на {deviation_pct:.1f}% "
        f"выше базового уровня ({baseline_e_climate:.6f}). Это указывает на реальный перетоп, "
        f"а не похолодание; переплата — {float(overpay):.0f} ₽/мес. "
        "Основание: ГОСТ Р ИСО 50001 (нормализация по ГСОП), 261-ФЗ."
    )
    return AnomalyCandidate(
        resource_type="heat",
        anomaly_type="heat_overheat_gsop",
        severity=severity,
        is_safety_alert=False,
        actual_value=round(e_climate, 6),
        baseline_value=round(baseline_e_climate, 6),
        deviation_pct=deviation_pct,
        overpay_rub_month=overpay,
        explanation_text=explanation,
        norm_ref="ГОСТ Р ИСО 50001 (ГСОП); 261-ФЗ",
    )


def detect_gas_boiler_degradation(
    e_climate_series_3m: Sequence[float],
    baseline_e_climate: float | None,
    area_m2: float,
    hdd_gsop: float,
    avg_temp_c: float,
    rate_rub: float,
) -> AnomalyCandidate | None:
    """Rule 4: Gas E_climate grows 3 consecutive months and exceeds baseline by >15%."""
    if not is_heating_month(avg_temp_c) or area_m2 <= 0 or hdd_gsop <= 0:
        return None
    if len(e_climate_series_3m) != 3 or baseline_e_climate is None or baseline_e_climate <= 0:
        return None

    m1, m2, m3 = (float(x) for x in e_climate_series_3m)
    if not (m1 > 0 and m2 > 0 and m3 > 0):
        return None
    if not (m1 < m2 < m3):
        return None

    deviation_pct = calc_deviation_pct(m3, baseline_e_climate)
    if deviation_pct <= 15.0:
        return None

    severity = "critical" if deviation_pct > 25.0 else "warning"
    overpay = _to_rub((m3 - baseline_e_climate) * area_m2 * hdd_gsop * rate_rub)

    explanation = (
        f"Погодонормализованный расход газа E_climate растёт 3 месяца подряд "
        f"({m1:.5f} → {m2:.5f} → {m3:.5f} м³/(м²·ГСОП)) и уже на {deviation_pct:.1f}% "
        f"превышает базу ({baseline_e_climate:.5f}), что свидетельствует о деградации КПД газового котла. "
        f"Переплата — {float(overpay):.0f} ₽/мес. "
        "Основание: ГОСТ Р ИСО 50001 (контроль эффективности генерирующего оборудования), 261-ФЗ."
    )
    return AnomalyCandidate(
        resource_type="gas",
        anomaly_type="gas_boiler_degradation",
        severity=severity,
        is_safety_alert=False,
        actual_value=round(m3, 6),
        baseline_value=round(baseline_e_climate, 6),
        deviation_pct=deviation_pct,
        overpay_rub_month=overpay,
        explanation_text=explanation,
        norm_ref="ГОСТ Р ИСО 50001; 261-ФЗ",
    )


def detect_verification_risk(
    next_verification_date: date,
    reference_date: date,
    avg_cost_6m: float,
    resource_type: str,
) -> AnomalyCandidate | None:
    """Rule 5 (261-FZ): Meter verification due <= 30 days or overdue (×1.5 normative risk)."""
    days_left = (next_verification_date - reference_date).days
    if days_left > VERIFICATION_RISK_DAYS:
        return None

    is_overdue = days_left < 0
    severity = "critical" if is_overdue else "warning"
    is_safety_alert = is_overdue
    overpay_risk = _to_rub(0.5 * max(0.0, avg_cost_6m))

    if is_overdue:
        timing_text = f"просрочена на {abs(days_left)} дн. (срок истёк {next_verification_date.strftime('%d.%m.%Y')})"
    elif days_left == 0:
        timing_text = f"истекает сегодня ({next_verification_date.strftime('%d.%m.%Y')})"
    else:
        timing_text = f"истекает через {days_left} дн. ({next_verification_date.strftime('%d.%m.%Y')})"

    resource_label = RESOURCE_LABELS_RU.get(resource_type, resource_type)
    explanation = (
        f"Поверка прибора учёта ({resource_label}) {timing_text}. "
        f"По 261-ФЗ ст. 13 при просрочке поверки начисления переводятся на расчёт по нормативу с "
        f"повышающим коэффициентом ×1,5 — финансовый риск переплаты составляет {float(overpay_risk):.0f} ₽/мес."
    )
    return AnomalyCandidate(
        resource_type=resource_type,
        anomaly_type="verification_risk",
        severity=severity,
        is_safety_alert=is_safety_alert,
        actual_value=float(days_left),
        baseline_value=float(VERIFICATION_RISK_DAYS),
        deviation_pct=round(50.0, 2),
        overpay_rub_month=overpay_risk,
        explanation_text=explanation,
        norm_ref="261-ФЗ ст. 13 (поверка и коэффициент ×1,5)",
    )


def build_recommendation_for_anomaly(
    anomaly: AnomalyCandidate,
    area_m2: float = 100.0,
) -> RecommendationCandidate:
    """Generate an explainable Russian recommendation with savings, CAPEX, and payback."""
    overpay = float(anomaly.overpay_rub_month)
    saving_month = _to_rub(overpay)

    if anomaly.anomaly_type == "electric_overuse":
        saving_year = _to_rub(overpay * FULL_YEAR_MONTHS)
        capex = _to_rub(max(12000.0, area_m2 * 180.0))
        title = "График отключения вывесок/ПК в нерабочие часы и аудит LED-освещения"
        explanation = (
            "Внедрение таймеров отключения наружной вывески и автоматического перехода рабочих станций "
            "в спящий режим, а также замена устаревших светильников на LED устраняют ночной перерасход."
        )
        steps = [
            "Настроить реле времени на вывеску и освещение зала вне режима работы ОПС.",
            "Включить политику автоотключения ПК и термопотов в конце смены.",
            "Проверить долю LED-светильников и заменить оставшиеся люминесцентные лампы.",
        ]
        measure_code = "pc_signage_schedule"
    elif anomaly.anomaly_type == "water_leak":
        saving_year = _to_rub(overpay * FULL_YEAR_MONTHS)
        capex = _to_rub(8500.0)
        title = "Срочная ревизия узла ХВС/ГВС и устранение протечки"
        explanation = (
            "Высокая кратность расхода воды указывает на утечку в арматуре или скрытом участке трубы. "
            "Локализация и ремонт полностью возвращают расход к базовому уровню."
        )
        steps = [
            "Проверить показания счётчика воды при полностью закрытых кранах (тест самохода).",
            "Осмотреть запорную арматуру, сливные бачки и подводки в санузле.",
            "Заменить изношенные прокладки/клапаны и зафиксировать акт осмотра в журнале.",
        ]
        measure_code = "fix_leaks"
    elif anomaly.anomaly_type == "heat_overheat_gsop":
        saving_year = _to_rub(overpay * HEATING_SEASON_MONTHS)
        capex = _to_rub(max(18000.0, area_m2 * 160.0))
        title = "Балансировка ИТП и настройка погодного регулирования по ГСОП"
        explanation = (
            "Погодозависимое регулирование подачи теплоносителя и ночное снижение температуры на 2–3 °C "
            "устраняют перетоп без снижения комфорта персонала и посетителей."
        )
        steps = [
            "Проверить калибровку датчика наружной температуры и график ИТП.",
            "Выполнить гидравлическую балансировку стояков и настроить ночной режим.",
            "Проконтролировать снижение удельного E_climate в следующем месяце.",
        ]
        measure_code = "night_heating"
    elif anomaly.anomaly_type == "gas_boiler_degradation":
        saving_year = _to_rub(overpay * HEATING_SEASON_MONTHS)
        capex = _to_rub(15000.0)
        title = "Внеочередное ТО горелки газового котла и очистка теплообменника"
        explanation = (
            "Последовательный рост расхода газа на 1 ГСОП в течение 3 месяцев вызван падением КПД котла. "
            "Сервисная чистка и настройка газовоздушной смеси восстанавливают паспортный КПД."
        )
        steps = [
            "Вызвать сертифицированного подрядчика для диагностики горелки и автоматики.",
            "Очистить теплообменник от нагара и накипи, проверить тягу дымохода.",
            "Выполнить режимно-наладочную проверку КПД котла и зафиксировать результат.",
        ]
        measure_code = "boiler_maintenance"
    else:
        saving_year = _to_rub(overpay * FULL_YEAR_MONTHS)
        capex = _to_rub(4500.0)
        title = "Организовать срочную поверку или замену прибора учёта по 261-ФЗ"
        explanation = (
            "Своевременная поверка исключает переход расчётов ресурсоснабжающей организации "
            "на норматив с повышающим коэффициентом ×1,5."
        )
        steps = [
            "Подать заявку в аккредитованную метрологическую службу или назначить подрядчика.",
            "Провести поверку прибора учёта на месте либо замену с опломбировкой.",
            "Обновить дату следующей поверки в карточке счётчика и передать акт в УК/РСО.",
        ]
        measure_code = "meter_verification"

    payback_months = (
        round(float(capex) / float(saving_month), 1)
        if saving_month > Decimal("0")
        else None
    )

    return RecommendationCandidate(
        measure_code=measure_code,
        title=title,
        explanation_text=explanation,
        action_steps_json=steps,
        saving_rub_month=saving_month,
        saving_rub_year=saving_year,
        capex_rub=capex,
        payback_months=payback_months,
        norm_ref=anomaly.norm_ref,
    )


def _default_reference_date(year: int, month: int) -> date:
    last_day = calendar.monthrange(year, month)[1]
    return date(year, month, min(24, last_day))


def _resolve_tariff_rate(
    db: Session,
    region_id: int,
    resource_type: str,
    period_date: date,
) -> float:
    tariffs = db.scalars(
        select(Tariff)
        .where(
            Tariff.region_id == region_id,
            Tariff.resource_type == resource_type,
            Tariff.effective_from <= period_date,
        )
        .order_by(Tariff.effective_from.desc())
    ).all()
    for tariff in tariffs:
        if tariff.effective_to is None or tariff.effective_to >= period_date:
            return float(tariff.rate_rub)
    return 0.0


def _previous_months(year: int, month: int, count: int) -> list[tuple[int, int]]:
    result: list[tuple[int, int]] = []
    y, m = year, month
    for _ in range(count):
        m -= 1
        if m == 0:
            m = 12
            y -= 1
        result.append((y, m))
    return result


def _office_resource_consumption(
    readings: Sequence[MeterReading],
    meters_by_id: dict[int, Meter],
    resource_type: str,
    year: int,
    month: int,
) -> float | None:
    total = 0.0
    found = False
    for reading in readings:
        meter = meters_by_id.get(reading.meter_id)
        if meter is None or meter.resource_type != resource_type:
            continue
        if reading.period_year == year and reading.period_month == month:
            total += float(reading.consumption)
            found = True
    return total if found else None


def recalculate_office(
    db: Session,
    office_id: int,
    year: int = 2026,
    month: int = 11,
    *,
    reference_date: date | None = None,
    commit: bool = True,
) -> dict[str, int]:
    """Idempotently recalculate anomalies and recommendations for a single post office."""
    office = db.get(PostOffice, office_id)
    if office is None:
        return {"anomalies_created": 0, "recommendations_created": 0}

    ref_date = reference_date or _default_reference_date(year, month)
    period_date = date(year, month, 1)

    weather = db.scalar(
        select(WeatherMonthly).where(
            WeatherMonthly.region_id == office.region_id,
            WeatherMonthly.year == year,
            WeatherMonthly.month == month,
        )
    )
    avg_temp_c = weather.avg_temp_c if weather is not None else 0.0
    hdd_gsop = (
        weather.hdd_gsop
        if weather is not None
        else calc_hdd_gsop(avg_temp_c, calendar.monthrange(year, month)[1])
    )

    office_meters = db.scalars(
        select(Meter).where(Meter.post_office_id == office.id, Meter.is_active.is_(True))
    ).all()
    meters_by_id = {m.id: m for m in office_meters}

    office_readings = db.scalars(
        select(MeterReading).where(MeterReading.post_office_id == office.id)
    ).all()

    peer_offices = db.scalars(
        select(PostOffice).where(
            PostOffice.office_type_code == office.office_type_code,
            PostOffice.heating_type == office.heating_type,
            PostOffice.id != office.id,
        )
    ).all()
    peer_by_id = {p.id: p for p in peer_offices}
    peer_readings_by_office: dict[int, list[MeterReading]] = {}
    peer_meters_by_id: dict[int, Meter] = {}
    if peer_by_id:
        peer_ids = list(peer_by_id.keys())
        for pm in db.scalars(select(Meter).where(Meter.post_office_id.in_(peer_ids))).all():
            peer_meters_by_id[pm.id] = pm
        for pr in db.scalars(
            select(MeterReading).where(
                MeterReading.post_office_id.in_(peer_ids),
                MeterReading.period_year == year,
                MeterReading.period_month == month,
            )
        ).all():
            peer_readings_by_office.setdefault(pr.post_office_id, []).append(pr)

    candidates: list[AnomalyCandidate] = []

    # 1. Electricity overuse
    elec_q = _office_resource_consumption(
        office_readings, meters_by_id, "electricity", year, month
    )
    if elec_q is not None:
        yoy_elec_q = _office_resource_consumption(
            office_readings, meters_by_id, "electricity", year - 1, month
        )
        yoy_e_m2 = (
            yoy_elec_q / office.area_m2
            if yoy_elec_q is not None and office.area_m2 > 0
            else None
        )
        cluster_e_m2: list[float] = []
        for pid, peer in peer_by_id.items():
            pq = _office_resource_consumption(
                peer_readings_by_office.get(pid, []),
                peer_meters_by_id,
                "electricity",
                year,
                month,
            )
            if pq is not None and peer.area_m2 > 0:
                cluster_e_m2.append(pq / peer.area_m2)
        baseline_e_m2 = calc_baseline_enb(yoy_e_m2, cluster_e_m2)
        rate_elec = _resolve_tariff_rate(db, office.region_id, "electricity", period_date)
        elec_anom = detect_electric_overuse(elec_q, office.area_m2, baseline_e_m2, rate_elec)
        if elec_anom is not None:
            candidates.append(elec_anom)

    # 2. Water leak (vs 6-month average)
    water_q = _office_resource_consumption(
        office_readings, meters_by_id, "water", year, month
    )
    if water_q is not None:
        prev_6 = _previous_months(year, month, 6)
        hist_water: list[float] = []
        for py, pm in prev_6:
            hq = _office_resource_consumption(
                office_readings, meters_by_id, "water", py, pm
            )
            if hq is not None and hq > 0:
                hist_water.append(hq)
        avg_6m_water = statistics.mean(hist_water) if hist_water else None
        rate_water = _resolve_tariff_rate(db, office.region_id, "water", period_date)
        water_anom = detect_water_leak(water_q, avg_6m_water, rate_water)
        if water_anom is not None:
            candidates.append(water_anom)

    # 3. Heat overheat (weather-normalized by GSOP)
    heat_q = _office_resource_consumption(
        office_readings, meters_by_id, "heat", year, month
    )
    if heat_q is not None and is_heating_month(avg_temp_c):
        yoy_heat_q = _office_resource_consumption(
            office_readings, meters_by_id, "heat", year - 1, month
        )
        yoy_weather = db.scalar(
            select(WeatherMonthly).where(
                WeatherMonthly.region_id == office.region_id,
                WeatherMonthly.year == year - 1,
                WeatherMonthly.month == month,
            )
        )
        yoy_hdd = yoy_weather.hdd_gsop if yoy_weather is not None else hdd_gsop
        yoy_e_clim = (
            calc_e_climate(yoy_heat_q, office.area_m2, yoy_hdd)
            if yoy_heat_q is not None
            else None
        )
        cluster_heat_clim: list[float] = []
        for pid, peer in peer_by_id.items():
            pq = _office_resource_consumption(
                peer_readings_by_office.get(pid, []),
                peer_meters_by_id,
                "heat",
                year,
                month,
            )
            if pq is not None:
                pw = db.scalar(
                    select(WeatherMonthly).where(
                        WeatherMonthly.region_id == peer.region_id,
                        WeatherMonthly.year == year,
                        WeatherMonthly.month == month,
                    )
                )
                phdd = pw.hdd_gsop if pw is not None else hdd_gsop
                ec = calc_e_climate(pq, peer.area_m2, phdd)
                if ec is not None:
                    cluster_heat_clim.append(ec)
        baseline_heat_clim = calc_baseline_enb(yoy_e_clim, cluster_heat_clim)
        rate_heat = _resolve_tariff_rate(db, office.region_id, "heat", period_date)
        heat_anom = detect_heat_overheat_gsop(
            heat_q,
            office.area_m2,
            hdd_gsop,
            avg_temp_c,
            baseline_heat_clim,
            rate_heat,
        )
        if heat_anom is not None:
            candidates.append(heat_anom)

    # 4. Gas boiler degradation (3 consecutive months increasing E_climate)
    gas_q = _office_resource_consumption(
        office_readings, meters_by_id, "gas", year, month
    )
    if gas_q is not None and is_heating_month(avg_temp_c):
        prev_2 = list(reversed(_previous_months(year, month, 2))) + [(year, month)]
        series_3m: list[float] = []
        for sy, sm in prev_2:
            sq = _office_resource_consumption(office_readings, meters_by_id, "gas", sy, sm)
            sw = db.scalar(
                select(WeatherMonthly).where(
                    WeatherMonthly.region_id == office.region_id,
                    WeatherMonthly.year == sy,
                    WeatherMonthly.month == sm,
                )
            )
            shdd = sw.hdd_gsop if sw is not None else hdd_gsop
            ec = calc_e_climate(sq, office.area_m2, shdd) if sq is not None else None
            if ec is not None:
                series_3m.append(ec)

        yoy_gas_q = _office_resource_consumption(
            office_readings, meters_by_id, "gas", year - 1, month
        )
        yoy_weather = db.scalar(
            select(WeatherMonthly).where(
                WeatherMonthly.region_id == office.region_id,
                WeatherMonthly.year == year - 1,
                WeatherMonthly.month == month,
            )
        )
        yoy_hdd = yoy_weather.hdd_gsop if yoy_weather is not None else hdd_gsop
        yoy_gas_clim = (
            calc_e_climate(yoy_gas_q, office.area_m2, yoy_hdd)
            if yoy_gas_q is not None
            else None
        )
        cluster_gas_clim: list[float] = []
        for pid, peer in peer_by_id.items():
            pq = _office_resource_consumption(
                peer_readings_by_office.get(pid, []),
                peer_meters_by_id,
                "gas",
                year,
                month,
            )
            if pq is not None:
                pw = db.scalar(
                    select(WeatherMonthly).where(
                        WeatherMonthly.region_id == peer.region_id,
                        WeatherMonthly.year == year,
                        WeatherMonthly.month == month,
                    )
                )
                phdd = pw.hdd_gsop if pw is not None else hdd_gsop
                ec = calc_e_climate(pq, peer.area_m2, phdd)
                if ec is not None:
                    cluster_gas_clim.append(ec)
        baseline_gas_clim = calc_baseline_enb(yoy_gas_clim, cluster_gas_clim)
        rate_gas = _resolve_tariff_rate(db, office.region_id, "gas", period_date)
        gas_anom = detect_gas_boiler_degradation(
            series_3m,
            baseline_gas_clim,
            office.area_m2,
            hdd_gsop,
            avg_temp_c,
            rate_gas,
        )
        if gas_anom is not None:
            candidates.append(gas_anom)

    # 5. Verification risk (261-FZ <= 30 days or overdue)
    prev_6_set = set(_previous_months(year, month, 6)) | {(year, month)}
    for meter in office_meters:
        meter_costs = [
            float(r.cost_rub)
            for r in office_readings
            if r.meter_id == meter.id and (r.period_year, r.period_month) in prev_6_set
        ]
        avg_cost_6m = statistics.mean(meter_costs) if meter_costs else 0.0
        verif_anom = detect_verification_risk(
            meter.next_verification_date,
            ref_date,
            avg_cost_6m,
            meter.resource_type,
        )
        if verif_anom is not None:
            candidates.append(verif_anom)

    # Idempotent persistence: preserve status if an anomaly type was already acknowledged/resolved
    existing_anomalies = db.scalars(
        select(Anomaly).where(
            Anomaly.post_office_id == office.id,
            Anomaly.period_year == year,
            Anomaly.period_month == month,
        )
    ).all()
    existing_anomaly_ids = [a.id for a in existing_anomalies]
    existing_status_by_key = {
        (a.anomaly_type, a.resource_type): a.status for a in existing_anomalies
    }

    existing_rec_status_by_measure: dict[str, str] = {}
    if existing_anomaly_ids:
        existing_recs = db.scalars(
            select(Recommendation).where(
                Recommendation.anomaly_id.in_(existing_anomaly_ids)
            )
        ).all()
        for rec in existing_recs:
            existing_rec_status_by_measure[rec.measure_code] = rec.status
            db.delete(rec)
        db.flush()
        for anom in existing_anomalies:
            db.delete(anom)
        db.flush()

    anomalies_created = 0
    recommendations_created = 0
    for cand in candidates:
        anom_status = existing_status_by_key.get(
            (cand.anomaly_type, cand.resource_type), "open"
        )
        anomaly_row = Anomaly(
            post_office_id=office.id,
            resource_type=cand.resource_type,
            period_year=year,
            period_month=month,
            anomaly_type=cand.anomaly_type,
            severity=cand.severity,
            is_safety_alert=cand.is_safety_alert,
            actual_value=cand.actual_value,
            baseline_value=cand.baseline_value,
            deviation_pct=cand.deviation_pct,
            overpay_rub_month=cand.overpay_rub_month,
            explanation_text=cand.explanation_text,
            norm_ref=cand.norm_ref,
            status=anom_status,
        )
        db.add(anomaly_row)
        db.flush()
        anomalies_created += 1

        rec_cand = build_recommendation_for_anomaly(cand, area_m2=office.area_m2)
        rec_status = existing_rec_status_by_measure.get(rec_cand.measure_code, "new")
        rec_row = Recommendation(
            post_office_id=office.id,
            anomaly_id=anomaly_row.id,
            measure_code=rec_cand.measure_code,
            title=rec_cand.title,
            explanation_text=rec_cand.explanation_text,
            action_steps_json=rec_cand.action_steps_json,
            saving_rub_month=rec_cand.saving_rub_month,
            saving_rub_year=rec_cand.saving_rub_year,
            capex_rub=rec_cand.capex_rub,
            payback_months=rec_cand.payback_months,
            norm_ref=rec_cand.norm_ref,
            status=rec_status,
        )
        db.add(rec_row)
        recommendations_created += 1

    if commit:
        db.commit()
    else:
        db.flush()

    return {
        "anomalies_created": anomalies_created,
        "recommendations_created": recommendations_created,
    }


def recalculate_all(
    db: Session,
    year: int = 2026,
    month: int = 11,
    *,
    reference_date: date | None = None,
    commit: bool = True,
) -> dict[str, int]:
    """Idempotently recalculate anomalies and recommendations for all post offices."""
    office_ids = db.scalars(select(PostOffice.id).order_by(PostOffice.id.asc())).all()
    total_anomalies = 0
    total_recommendations = 0

    for oid in office_ids:
        res = recalculate_office(
            db,
            oid,
            year=year,
            month=month,
            reference_date=reference_date,
            commit=False,
        )
        total_anomalies += res["anomalies_created"]
        total_recommendations += res["recommendations_created"]

    if commit:
        db.commit()
    else:
        db.flush()

    return {
        "offices_processed": len(office_ids),
        "anomalies_created": total_anomalies,
        "recommendations_created": total_recommendations,
    }
