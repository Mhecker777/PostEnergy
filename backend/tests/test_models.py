from datetime import date
from decimal import Decimal

import pytest
from sqlalchemy import create_engine, inspect
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.db.base import Base
import app.db.models  # noqa: F401
from app.db.models import (
    Anomaly,
    AuditLog,
    CustomFieldDefinition,
    Dictionary,
    DictionaryItem,
    Equipment,
    MaintenanceTask,
    Meter,
    MeterReading,
    PostOffice,
    Recommendation,
    Region,
    Tariff,
    User,
    WeatherMonthly,
)


EXPECTED_TABLES = {
    "users",
    "audit_logs",
    "regions",
    "weather_monthly",
    "tariffs",
    "dictionaries",
    "dictionary_items",
    "custom_field_definitions",
    "post_offices",
    "equipment",
    "meters",
    "meter_readings",
    "maintenance_tasks",
    "anomalies",
    "recommendations",
}


@pytest.fixture()
def db_session() -> Session:
    engine = create_engine("sqlite+pysqlite:///:memory:", future=True)
    Base.metadata.create_all(bind=engine)
    with Session(engine) as session:
        yield session


def test_metadata_contains_all_15_tables_and_gin_indexes() -> None:
    assert set(Base.metadata.tables.keys()) == EXPECTED_TABLES

    post_office_indexes = {
        idx.name: idx for idx in Base.metadata.tables["post_offices"].indexes
    }
    equipment_indexes = {
        idx.name: idx for idx in Base.metadata.tables["equipment"].indexes
    }
    task_indexes = {
        idx.name: idx for idx in Base.metadata.tables["maintenance_tasks"].indexes
    }

    assert "ix_post_offices_custom_fields_gin" in post_office_indexes
    assert (
        post_office_indexes["ix_post_offices_custom_fields_gin"].dialect_options[
            "postgresql"
        ]["using"]
        == "gin"
    )
    assert "ix_equipment_custom_fields_gin" in equipment_indexes
    assert (
        equipment_indexes["ix_equipment_custom_fields_gin"].dialect_options[
            "postgresql"
        ]["using"]
        == "gin"
    )
    assert "ix_maintenance_tasks_custom_fields_gin" in task_indexes
    assert (
        task_indexes["ix_maintenance_tasks_custom_fields_gin"].dialect_options[
            "postgresql"
        ]["using"]
        == "gin"
    )


def test_create_region_office_meter_reading_chain(db_session: Session) -> None:
    inspector = inspect(db_session.get_bind())
    assert set(inspector.get_table_names()) == EXPECTED_TABLES

    region = Region(
        code="EKB",
        name="Екатеринбург и область",
        center_lat=56.8389,
        center_lon=60.6057,
        default_zoom=10,
    )
    db_session.add(region)
    db_session.flush()

    office = PostOffice(
        postal_code="620014",
        name="ОПС №620014",
        region_id=region.id,
        office_type_code="urban",
        address="г. Екатеринбург, ул. Малышева, 15",
        lat=56.835,
        lon=60.601,
        area_m2=120.5,
        floors=1,
        work_schedule="Пн-Сб 08:00-20:00",
        monthly_visitors=4500,
        heating_type="central",
        manager_name="Иванова А.П.",
        engineer_name="Петров С.В.",
        photos_json=["/uploads/offices/demo.jpg"],
        custom_fields={"has_led_lighting": True, "last_renovation_year": 2022},
    )
    db_session.add(office)
    db_session.flush()

    meter = Meter(
        post_office_id=office.id,
        resource_type="electricity",
        serial_number="EL-620014-01",
        unit="кВт·ч",
        installed_at=date(2024, 1, 15),
        verification_interval_months=96,
        next_verification_date=date(2032, 1, 15),
        is_active=True,
    )
    db_session.add(meter)
    db_session.flush()

    reading = MeterReading(
        meter_id=meter.id,
        post_office_id=office.id,
        period_year=2026,
        period_month=11,
        reading_date=date(2026, 11, 24),
        value_cumulative=Decimal("15420.500"),
        consumption=Decimal("1820.250"),
        cost_rub=Decimal("13651.88"),
        is_counter_reset=False,
        validation_status="ok",
        source="manual",
    )
    db_session.add(reading)
    db_session.commit()

    db_session.refresh(office)
    assert office.region.code == "EKB"
    assert len(office.meters) == 1
    assert len(office.meters[0].readings) == 1
    assert office.meters[0].readings[0].consumption == Decimal("1820.250")


def test_meter_reading_unique_constraint(db_session: Session) -> None:
    region = Region(
        code="MSK",
        name="Москва",
        center_lat=55.7558,
        center_lon=37.6173,
        default_zoom=10,
    )
    db_session.add(region)
    db_session.flush()

    office = PostOffice(
        postal_code="101000",
        name="ОПС №101000",
        region_id=region.id,
        office_type_code="flagship",
        address="г. Москва, ул. Мясницкая, 26",
        lat=55.762,
        lon=37.638,
        area_m2=260.0,
        floors=2,
        work_schedule="Пн-Вс 08:00-22:00",
        monthly_visitors=12000,
        heating_type="central",
    )
    db_session.add(office)
    db_session.flush()

    meter = Meter(
        post_office_id=office.id,
        resource_type="water",
        serial_number="W-101000-01",
        unit="м³",
        installed_at=date(2023, 5, 1),
        verification_interval_months=48,
        next_verification_date=date(2027, 5, 1),
    )
    db_session.add(meter)
    db_session.flush()

    first = MeterReading(
        meter_id=meter.id,
        post_office_id=office.id,
        period_year=2026,
        period_month=11,
        reading_date=date(2026, 11, 20),
        value_cumulative=Decimal("410.000"),
        consumption=Decimal("18.500"),
        cost_rub=Decimal("1850.00"),
    )
    duplicate = MeterReading(
        meter_id=meter.id,
        post_office_id=office.id,
        period_year=2026,
        period_month=11,
        reading_date=date(2026, 11, 25),
        value_cumulative=Decimal("425.000"),
        consumption=Decimal("15.000"),
        cost_rub=Decimal("1500.00"),
    )
    db_session.add(first)
    db_session.flush()
    db_session.add(duplicate)

    with pytest.raises(IntegrityError):
        db_session.flush()


def test_remaining_models_and_unique_constraints(db_session: Session) -> None:
    region = Region(
        code="SPB",
        name="Санкт-Петербург",
        center_lat=59.9343,
        center_lon=30.3351,
        default_zoom=10,
    )
    db_session.add(region)
    db_session.flush()

    office = PostOffice(
        postal_code="191025",
        name="ОПС №191025",
        region_id=region.id,
        office_type_code="urban",
        address="г. Санкт-Петербург, Невский пр., 87",
        lat=59.931,
        lon=30.361,
        area_m2=110.0,
        floors=1,
        work_schedule="Пн-Сб 08:00-20:00",
        monthly_visitors=5200,
        heating_type="central",
    )
    db_session.add(office)
    db_session.flush()

    user = User(
        email="ops@post-energy.ru",
        password_hash="hashed",
        full_name="Сидоров А.В.",
        role="ops",
        is_demo=True,
    )
    dictionary = Dictionary(code="office_types", name="Типы ОПС", is_system=True)
    db_session.add_all([user, dictionary])
    db_session.flush()

    dict_item = DictionaryItem(
        dictionary_id=dictionary.id,
        code="urban",
        label="Городское",
        sort_order=2,
    )
    cf_def = CustomFieldDefinition(
        entity_type="post_office",
        field_key="has_led_lighting",
        label="LED-освещение",
        field_type="boolean",
        is_filterable=True,
    )
    weather = WeatherMonthly(
        region_id=region.id,
        year=2026,
        month=11,
        avg_temp_c=1.2,
        days_in_month=30,
        hdd_gsop=564.0,
        source="seed",
    )
    tariff = Tariff(
        region_id=region.id,
        resource_type="water",
        unit="м³",
        rate_rub=Decimal("95.50"),
        effective_from=date(2026, 1, 1),
    )
    equipment = Equipment(
        post_office_id=office.id,
        equipment_type_code="itp",
        name="Тепловой узел Danfoss",
        power_kw=45.0,
        install_year=2021,
        custom_fields={"automated": True},
    )
    task = MaintenanceTask(
        post_office_id=office.id,
        task_type_code="repair",
        title="Проверка ХВС",
        status="planned",
        due_date=date(2026, 11, 28),
        created_by=user.id,
    )
    anomaly = Anomaly(
        post_office_id=office.id,
        resource_type="water",
        period_year=2026,
        period_month=11,
        anomaly_type="water_leak",
        severity="critical",
        is_safety_alert=True,
        actual_value=52.0,
        baseline_value=18.5,
        deviation_pct=181.1,
        overpay_rub_month=Decimal("3199.25"),
        explanation_text="Подозрение на скрытую протечку воды",
        norm_ref="261-ФЗ",
    )
    db_session.add_all(
        [dict_item, cf_def, weather, tariff, equipment, task, anomaly]
    )
    db_session.flush()

    recommendation = Recommendation(
        post_office_id=office.id,
        anomaly_id=anomaly.id,
        measure_code="fix_leaks",
        title="Устранить утечку на вводе ХВС",
        explanation_text="Заменить прокладки и проверить сантехнику",
        action_steps_json=["Осмотр узла", "Замена арматуры"],
        saving_rub_month=Decimal("3199.25"),
        saving_rub_year=Decimal("38391.00"),
        capex_rub=Decimal("8500.00"),
        payback_months=2.7,
        norm_ref="ИСО 50001",
    )
    audit = AuditLog(
        user_id=user.id,
        user_role=user.role,
        action="create",
        entity_type="post_office",
        entity_id=office.id,
        diff_json={"new": {"postal_code": "191025"}},
    )
    db_session.add_all([recommendation, audit])
    db_session.commit()

    # Check unique constraint on WeatherMonthly (region_id, year, month)
    db_session.add(
        WeatherMonthly(
            region_id=region.id,
            year=2026,
            month=11,
            avg_temp_c=0.5,
            days_in_month=30,
            hdd_gsop=585.0,
            source="manual",
        )
    )
    with pytest.raises(IntegrityError):
        db_session.flush()
