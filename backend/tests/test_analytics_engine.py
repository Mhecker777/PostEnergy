from datetime import date
from decimal import Decimal

import pytest
from sqlalchemy import create_engine, select
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool

from app.db.base import Base
import app.db.models  # noqa: F401
from app.db.models.analytics import Anomaly, Recommendation
from app.db.models.geo import Region, Tariff, WeatherMonthly
from app.db.models.office import Meter, MeterReading, PostOffice
from app.services.analytics_engine import (
    build_recommendation_for_anomaly,
    calc_baseline_enb,
    calc_e_climate,
    calc_efficiency_class,
    calc_hdd_gsop,
    calc_hr_score,
    calc_unit_metrics,
    detect_electric_overuse,
    detect_gas_boiler_degradation,
    detect_heat_overheat_gsop,
    detect_verification_risk,
    detect_water_leak,
    recalculate_all,
)


def test_gsop_and_unit_metrics_and_baseline() -> None:
    assert calc_hdd_gsop(-9.5, 30) == pytest.approx(885.0)
    assert calc_hdd_gsop(-5.5, 30) == pytest.approx(765.0)
    assert calc_hdd_gsop(22.0, 30) == 0.0

    # Non-heating month (>= 12°C) disables E_climate normalization
    assert calc_e_climate(10.0, 100.0, 200.0, avg_temp_c=12.5) is None
    e_clim = calc_e_climate(20.0, 100.0, 500.0, avg_temp_c=3.3)
    assert e_clim == pytest.approx(0.0004)

    metrics = calc_unit_metrics(consumption=1840.0, cost=14720.0, area_m2=100.0, visitors=2000)
    assert metrics.e_m2 == 18.4
    assert metrics.c_m2 == 147.2
    assert metrics.e_visitor == 0.92
    assert metrics.c_visitor == 7.36

    # YoY has priority over cluster median
    assert calc_baseline_enb(12.5, [10.0, 20.0, 30.0]) == 12.5
    assert calc_baseline_enb(None, [10.0, 20.0, 30.0]) == 20.0
    assert calc_baseline_enb(None, []) is None


@pytest.mark.parametrize(
    ("deviation", "expected_class"),
    [
        (-35.0, "A++"),
        (-30.0, "A++"),
        (-25.0, "A+"),
        (-20.0, "A+"),
        (-15.0, "A"),
        (-10.0, "A"),
        (0.0, "B"),
        (5.0, "B"),
        (10.0, "C"),
        (15.0, "C"),
        (22.0, "D"),
        (30.0, "D"),
        (35.0, "E"),
    ],
)
def test_efficiency_classes(deviation: float, expected_class: str) -> None:
    assert calc_efficiency_class(deviation) == expected_class


def test_gsop_cold_weather_does_not_trigger_false_anomaly() -> None:
    area_m2 = 120.0
    rate = 3000.0

    # Nov 2025: -5.5 C -> HDD = 765, Q = 15.3 Gcal -> E_climate = 15.3 / (120 * 765) = 0.00016667
    hdd_2025 = calc_hdd_gsop(-5.5, 30)
    baseline_e_climate = calc_e_climate(15.3, area_m2, hdd_2025)

    # Nov 2026: -9.5 C (4 C colder) -> HDD = 885, Q grows proportionally to 17.7 Gcal
    hdd_2026 = calc_hdd_gsop(-9.5, 30)
    q_2026 = 17.7

    anomaly = detect_heat_overheat_gsop(
        actual_q=q_2026,
        area_m2=area_m2,
        hdd_gsop=hdd_2026,
        avg_temp_c=-9.5,
        baseline_e_climate=baseline_e_climate,
        rate_rub=rate,
    )
    assert anomaly is None


def test_heat_overheat_gsop_detection() -> None:
    area_m2 = 100.0
    hdd = calc_hdd_gsop(-9.5, 30)  # 885
    rate = 3000.0
    baseline_e_climate = 0.0002
    # +29% overheat: Q = 0.0002 * 1.29 * 100 * 885 = 22.833 Gcal
    actual_q = baseline_e_climate * 1.29 * area_m2 * hdd

    anomaly = detect_heat_overheat_gsop(
        actual_q=actual_q,
        area_m2=area_m2,
        hdd_gsop=hdd,
        avg_temp_c=-9.5,
        baseline_e_climate=baseline_e_climate,
        rate_rub=rate,
    )
    assert anomaly is not None
    assert anomaly.anomaly_type == "heat_overheat_gsop"
    assert anomaly.severity == "critical"
    assert anomaly.is_safety_alert is False
    assert anomaly.deviation_pct == pytest.approx(29.0, abs=0.1)
    expected_overpay = (0.29 * baseline_e_climate) * area_m2 * hdd * rate
    assert float(anomaly.overpay_rub_month) == pytest.approx(expected_overpay, rel=1e-3)
    assert "ГСОП" in anomaly.explanation_text

    rec = build_recommendation_for_anomaly(anomaly, area_m2=area_m2)
    assert float(rec.saving_rub_year) == pytest.approx(float(rec.saving_rub_month) * 7, abs=0.05)


def test_electric_overuse_and_safety_alert() -> None:
    # +34% -> critical, not safety alert
    warn_or_crit = detect_electric_overuse(
        actual_q=1340.0, area_m2=100.0, baseline_e_m2=10.0, rate_rub=8.0
    )
    assert warn_or_crit is not None
    assert warn_or_crit.severity == "critical"
    assert warn_or_crit.is_safety_alert is False
    assert float(warn_or_crit.overpay_rub_month) == pytest.approx((1340.0 - 1000.0) * 8.0)

    # +45% -> critical + is_safety_alert=True
    safety = detect_electric_overuse(
        actual_q=1450.0, area_m2=100.0, baseline_e_m2=10.0, rate_rub=8.0
    )
    assert safety is not None
    assert safety.severity == "critical"
    assert safety.is_safety_alert is True


def test_water_leak_detection_and_safety_alert() -> None:
    # 2.8x average -> +180% -> critical + is_safety_alert=True
    leak = detect_water_leak(actual_q=56.0, avg_6m_q=20.0, rate_rub=100.0)
    assert leak is not None
    assert leak.anomaly_type == "water_leak"
    assert leak.severity == "critical"
    assert leak.is_safety_alert is True
    assert float(leak.overpay_rub_month) == pytest.approx((56.0 - 20.0) * 100.0)
    assert "261-ФЗ" in leak.explanation_text

    # Normal water (+20%) -> None
    assert detect_water_leak(actual_q=24.0, avg_6m_q=20.0, rate_rub=100.0) is None


def test_verification_risk_1_5x_rule() -> None:
    ref = date(2026, 11, 24)
    # 11 days left -> warning, not safety alert, risk = 0.5 * avg_cost_6m
    due_soon = detect_verification_risk(
        next_verification_date=date(2026, 12, 5),
        reference_date=ref,
        avg_cost_6m=4000.0,
        resource_type="water",
    )
    assert due_soon is not None
    assert due_soon.severity == "warning"
    assert due_soon.is_safety_alert is False
    assert float(due_soon.overpay_rub_month) == pytest.approx(2000.0)

    # 5 days overdue -> critical + is_safety_alert=True
    overdue = detect_verification_risk(
        next_verification_date=date(2026, 11, 19),
        reference_date=ref,
        avg_cost_6m=12000.0,
        resource_type="heat",
    )
    assert overdue is not None
    assert overdue.severity == "critical"
    assert overdue.is_safety_alert is True
    assert float(overdue.overpay_rub_month) == pytest.approx(6000.0)
    assert "×1,5" in overdue.explanation_text
    assert "Теплоснабжение" in overdue.explanation_text
    assert "(heat)" not in overdue.explanation_text


def test_gas_boiler_degradation_3_months() -> None:
    baseline = 0.01
    area_m2 = 70.0
    hdd = 750.0
    rate = 9.0

    # Growing 3 months in a row (+10% -> +17% -> +24%)
    anom = detect_gas_boiler_degradation(
        e_climate_series_3m=[0.0110, 0.0117, 0.0124],
        baseline_e_climate=baseline,
        area_m2=area_m2,
        hdd_gsop=hdd,
        avg_temp_c=-5.0,
        rate_rub=rate,
    )
    assert anom is not None
    assert anom.anomaly_type == "gas_boiler_degradation"
    assert anom.severity == "warning"
    assert anom.deviation_pct == pytest.approx(24.0, abs=0.1)

    # Non-monotonic 3 months -> no degradation anomaly
    no_anom = detect_gas_boiler_degradation(
        e_climate_series_3m=[0.0120, 0.0110, 0.0124],
        baseline_e_climate=baseline,
        area_m2=area_m2,
        hdd_gsop=hdd,
        avg_temp_c=-5.0,
        rate_rub=rate,
    )
    assert no_anom is None


def test_hr_score_formula() -> None:
    assert calc_hr_score(100.0, 100.0, 100.0) == 100.0
    assert calc_hr_score(80.0, 90.0, 70.0) == pytest.approx(0.5 * 80 + 0.3 * 90 + 0.2 * 70)
    assert calc_hr_score(120.0, -10.0, 50.0) == pytest.approx(0.5 * 100 + 0.3 * 0 + 0.2 * 50)


def test_recalculate_all_is_idempotent() -> None:
    engine = create_engine(
        "sqlite+pysqlite:///:memory:",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
        future=True,
    )
    Base.metadata.create_all(bind=engine)

    with Session(engine) as db:
        spb = Region(
            code="SPB",
            name="Санкт-Петербург",
            center_lat=59.9343,
            center_lon=30.3351,
            default_zoom=10,
        )
        db.add(spb)
        db.flush()

        db.add(
            Tariff(
                region_id=spb.id,
                resource_type="water",
                unit="м³",
                rate_rub=Decimal("100.00"),
                effective_from=date(2025, 1, 1),
            )
        )
        db.add(
            WeatherMonthly(
                region_id=spb.id,
                year=2026,
                month=11,
                avg_temp_c=1.0,
                days_in_month=30,
                hdd_gsop=calc_hdd_gsop(1.0, 30),
                source="seed",
            )
        )
        office = PostOffice(
            postal_code="191025",
            name="ОПС №191025",
            region_id=spb.id,
            office_type_code="urban",
            address="г. Санкт-Петербург, Невский пр., 87",
            lat=59.931,
            lon=30.361,
            area_m2=110.0,
            floors=1,
            work_schedule="Пн-Сб 08:00-20:00",
            monthly_visitors=5000,
            heating_type="central",
        )
        db.add(office)
        db.flush()

        water_meter = Meter(
            post_office_id=office.id,
            resource_type="water",
            serial_number="W-191025",
            unit="м³",
            installed_at=date(2024, 1, 1),
            verification_interval_months=48,
            next_verification_date=date(2028, 1, 1),
        )
        db.add(water_meter)
        db.flush()

        # 6 months normal (20 m3/month), then Nov 2026 spike (56 m3 = 2.8x)
        for m in range(5, 11):
            db.add(
                MeterReading(
                    meter_id=water_meter.id,
                    post_office_id=office.id,
                    period_year=2026,
                    period_month=m,
                    reading_date=date(2026, m, 24),
                    value_cumulative=Decimal(str(m * 20)),
                    consumption=Decimal("20.000"),
                    cost_rub=Decimal("2000.00"),
                )
            )
        db.add(
            MeterReading(
                meter_id=water_meter.id,
                post_office_id=office.id,
                period_year=2026,
                period_month=11,
                reading_date=date(2026, 11, 24),
                value_cumulative=Decimal("256.000"),
                consumption=Decimal("56.000"),
                cost_rub=Decimal("5600.00"),
            )
        )
        db.commit()

        first_run = recalculate_all(db, year=2026, month=11)
        second_run = recalculate_all(db, year=2026, month=11)

        assert first_run["offices_processed"] == 1
        assert first_run["anomalies_created"] == 1
        assert second_run["anomalies_created"] == 1

        anomalies = db.scalars(select(Anomaly)).all()
        recommendations = db.scalars(select(Recommendation)).all()
        assert len(anomalies) == 1
        assert len(recommendations) == 1
        assert anomalies[0].anomaly_type == "water_leak"
        assert anomalies[0].is_safety_alert is True
        assert recommendations[0].measure_code == "fix_leaks"
