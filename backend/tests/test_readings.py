from collections.abc import Generator
from datetime import date, timedelta
from decimal import Decimal
import io

from fastapi.testclient import TestClient
import openpyxl
import pytest
from sqlalchemy import create_engine, select
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import StaticPool

from app.core.security import create_access_token, hash_password
from app.db.base import Base
from app.db.models.geo import Region, Tariff, WeatherMonthly
from app.db.models.office import Meter, MeterReading, PostOffice
from app.db.models.user import AuditLog, User
from app.db.session import get_db
from app.main import app


@pytest.fixture()
def db_session() -> Generator[Session, None, None]:
    engine = create_engine(
        "sqlite+pysqlite:///:memory:",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
        future=True,
    )
    Base.metadata.create_all(bind=engine)
    TestingSessionLocal = sessionmaker(
        bind=engine, autocommit=False, autoflush=False, class_=Session
    )

    with TestingSessionLocal() as session:
        spb = Region(
            code="SPB",
            name="Санкт-Петербург",
            center_lat=59.9343,
            center_lon=30.3351,
            default_zoom=10,
        )
        session.add(spb)
        session.flush()

        session.add_all(
            [
                Tariff(
                    region_id=spb.id,
                    resource_type="water",
                    unit="м³",
                    rate_rub=Decimal("100.00"),
                    effective_from=date(2025, 1, 1),
                ),
                Tariff(
                    region_id=spb.id,
                    resource_type="electricity",
                    unit="кВт·ч",
                    rate_rub=Decimal("8.00"),
                    effective_from=date(2025, 1, 1),
                ),
                WeatherMonthly(
                    region_id=spb.id,
                    year=2026,
                    month=11,
                    avg_temp_c=1.0,
                    days_in_month=30,
                    hdd_gsop=570.0,
                    source="seed",
                ),
            ]
        )

        office = PostOffice(
            postal_code="191025",
            name="ОПС №191025",
            region_id=spb.id,
            office_type_code="urban",
            address="г. Санкт-Петербург, Невский пр., 87",
            lat=59.9311,
            lon=30.3609,
            area_m2=120.0,
            floors=1,
            work_schedule="Пн-Сб 08:00-20:00",
            monthly_visitors=5000,
            heating_type="central",
        )
        session.add(office)
        session.flush()

        water_meter = Meter(
            post_office_id=office.id,
            resource_type="water",
            serial_number="W-191025-01",
            unit="м³",
            installed_at=date(2023, 1, 1),
            verification_interval_months=48,
            next_verification_date=date.today() + timedelta(days=15),
            is_active=True,
        )
        elec_meter = Meter(
            post_office_id=office.id,
            resource_type="electricity",
            serial_number="EL-191025-01",
            unit="кВт·ч",
            installed_at=date(2023, 1, 1),
            verification_interval_months=72,
            next_verification_date=date.today() + timedelta(days=365),
            is_active=True,
        )
        session.add_all([water_meter, elec_meter])
        session.flush()

        # 6 months baseline for water (20 m3/mo -> cumulative 120 after Oct 2026)
        for m in range(5, 11):
            session.add(
                MeterReading(
                    meter_id=water_meter.id,
                    post_office_id=office.id,
                    period_year=2026,
                    period_month=m,
                    reading_date=date(2026, m, 24),
                    value_cumulative=Decimal(str((m - 4) * 20)),
                    consumption=Decimal("20.000"),
                    cost_rub=Decimal("2000.00"),
                    source="seed",
                )
            )
        # 1 prior month for electricity
        session.add(
            MeterReading(
                meter_id=elec_meter.id,
                post_office_id=office.id,
                period_year=2026,
                period_month=9,
                reading_date=date(2026, 9, 24),
                value_cumulative=Decimal("5000.000"),
                consumption=Decimal("1000.000"),
                cost_rub=Decimal("8000.00"),
                source="seed",
            )
        )

        pw = hash_password("demo1234")
        session.add_all(
            [
                User(
                    email="staff@post-energy.ru",
                    password_hash=pw,
                    full_name="Сотрудник",
                    role="staff",
                    region_id=spb.id,
                    post_office_id=office.id,
                    is_demo=True,
                ),
                User(
                    email="ops@post-energy.ru",
                    password_hash=pw,
                    full_name="Инженер",
                    role="ops",
                    is_demo=True,
                ),
            ]
        )
        session.commit()

        def _override_get_db() -> Generator[Session, None, None]:
            with TestingSessionLocal() as s:
                yield s

        app.dependency_overrides[get_db] = _override_get_db
        try:
            yield session
        finally:
            app.dependency_overrides.clear()


def _headers(db: Session, role: str) -> dict[str, str]:
    user = db.scalar(select(User).where(User.role == role))
    assert user is not None
    return {"Authorization": f"Bearer {create_access_token(user.id, user.role)}"}


def test_meters_endpoint_and_rbac(db_session: Session) -> None:
    client = TestClient(app)
    staff_h = _headers(db_session, "staff")
    ops_h = _headers(db_session, "ops")
    office = db_session.scalar(select(PostOffice))
    assert office is not None

    resp = client.get(f"/api/v1/offices/{office.id}/meters", headers=staff_h)
    assert resp.status_code == 200
    meters = resp.json()
    assert len(meters) == 2
    water_m = next(m for m in meters if m["resource_type"] == "water")
    assert water_m["last_reading_value"] == 120.0
    assert water_m["verification_status"] == "due_soon"

    # staff cannot create a meter
    assert (
        client.post(
            f"/api/v1/offices/{office.id}/meters",
            headers=staff_h,
            json={
                "resource_type": "gas",
                "serial_number": "G-01",
                "unit": "м³",
                "installed_at": "2026-01-01",
                "verification_interval_months": 48,
                "next_verification_date": "2030-01-01",
            },
        ).status_code
        == 403
    )

    # ops can create a meter
    created = client.post(
        f"/api/v1/offices/{office.id}/meters",
        headers=ops_h,
        json={
            "resource_type": "gas",
            "serial_number": "G-01",
            "unit": "м³",
            "installed_at": "2026-01-01",
            "verification_interval_months": 48,
            "next_verification_date": "2030-01-01",
        },
    )
    assert created.status_code == 201
    assert created.json()["serial_number"] == "G-01"


def test_reading_validation_422_and_409_typo_confirmation(db_session: Session) -> None:
    client = TestClient(app)
    staff_h = _headers(db_session, "staff")
    water_meter = db_session.scalar(select(Meter).where(Meter.resource_type == "water"))
    assert water_meter is not None

    # 1) value < previous (120) without reset -> 422
    neg_resp = client.post(
        "/api/v1/readings",
        headers=staff_h,
        json={
            "meter_id": water_meter.id,
            "period_year": 2026,
            "period_month": 11,
            "reading_date": "2026-11-24",
            "value_cumulative": 110.0,
            "is_counter_reset": False,
        },
    )
    assert neg_resp.status_code == 422

    # 2) >3x 6-month avg (avg=20, delta=80 -> 4x) without confirm_anomaly -> 409 POSSIBLE_TYPO
    typo_resp = client.post(
        "/api/v1/readings",
        headers=staff_h,
        json={
            "meter_id": water_meter.id,
            "period_year": 2026,
            "period_month": 11,
            "reading_date": "2026-11-24",
            "value_cumulative": 200.0,
            "is_counter_reset": False,
            "confirm_anomaly": False,
        },
    )
    assert typo_resp.status_code == 409
    typo_body = typo_resp.json()
    assert typo_body["code"] == "POSSIBLE_TYPO"
    assert typo_body["calculated_consumption"] == 80.0
    assert typo_body["avg_6m"] == 20.0

    # 3) Confirm with confirm_anomaly=true + validation_note -> 201 + water_leak recalculated
    ok_resp = client.post(
        "/api/v1/readings",
        headers=staff_h,
        json={
            "meter_id": water_meter.id,
            "period_year": 2026,
            "period_month": 11,
            "reading_date": "2026-11-24",
            "value_cumulative": 200.0,
            "is_counter_reset": False,
            "confirm_anomaly": True,
            "validation_note": "Подтверждено: прорыв трубы в подвале",
        },
    )
    assert ok_resp.status_code == 201
    ok_data = ok_resp.json()
    assert ok_data["reading"]["consumption"] == 80.0
    assert ok_data["reading"]["cost_rub"] == 8000.0
    assert ok_data["reading"]["validation_status"] == "warning_confirmed"
    assert any(
        a["anomaly_type"] == "water_leak" for a in ok_data["recalculated_anomalies"]
    )

    # Audit log recorded confirm_anomaly
    logs = db_session.scalars(
        select(AuditLog).where(AuditLog.action == "confirm_anomaly")
    ).all()
    assert len(logs) == 1

    # GET /readings with filters
    list_resp = client.get(
        "/api/v1/readings",
        headers=staff_h,
        params={"resource_type": "water", "year": 2026, "month": 11},
    )
    assert list_resp.status_code == 200
    assert list_resp.json()["total"] == 1


def test_import_template_and_csv_xlsx_preview_commit(db_session: Session) -> None:
    client = TestClient(app)
    ops_h = _headers(db_session, "ops")

    # Download XLSX template
    tpl_resp = client.get("/api/v1/readings/import/template", headers=ops_h)
    assert tpl_resp.status_code == 200
    wb_tpl = openpyxl.load_workbook(io.BytesIO(tpl_resp.content))
    ws_tpl = wb_tpl.active
    assert ws_tpl is not None
    headers = [cell.value for cell in ws_tpl[1]]
    assert "postal_code" in headers and "value_cumulative" in headers

    # CSV preview: 1 valid row (Oct 2026 electricity) + 1 invalid row (unknown office)
    csv_text = (
        "postal_code;resource_type;period_year;period_month;reading_date;value_cumulative;is_counter_reset;validation_note\n"
        "191025;electricity;2026;10;2026-10-24;6050.0;0;\n"
        "999999;electricity;2026;10;2026-10-24;100.0;0;\n"
    )
    csv_preview = client.post(
        "/api/v1/readings/import/preview",
        headers=ops_h,
        files={"file": ("readings.csv", csv_text.encode("utf-8-sig"), "text/csv")},
    )
    assert csv_preview.status_code == 200
    csv_data = csv_preview.json()
    assert csv_data["preview_token"]
    assert len(csv_data["valid_rows"]) == 1
    assert len(csv_data["error_rows"]) == 1
    assert csv_data["valid_rows"][0]["calculated_consumption"] == 1050.0
    assert csv_data["valid_rows"][0]["estimated_cost_rub"] == 8400.0

    # Commit valid row from CSV preview
    commit_csv = client.post(
        "/api/v1/readings/import/commit",
        headers=ops_h,
        json={"rows": csv_data["valid_rows"]},
    )
    assert commit_csv.status_code == 200
    assert commit_csv.json()["imported_count"] == 1

    # XLSX preview + commit for Nov 2026 electricity
    wb = openpyxl.Workbook()
    ws = wb.active
    assert ws is not None
    ws.append(
        [
            "postal_code",
            "resource_type",
            "period_year",
            "period_month",
            "reading_date",
            "value_cumulative",
            "is_counter_reset",
            "validation_note",
        ]
    )
    ws.append(["191025", "electricity", 2026, 11, "2026-11-24", 7150.0, 0, ""])
    buf = io.BytesIO()
    wb.save(buf)

    xlsx_preview = client.post(
        "/api/v1/readings/import/preview",
        headers=ops_h,
        files={
            "file": (
                "readings.xlsx",
                buf.getvalue(),
                "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            )
        },
    )
    assert xlsx_preview.status_code == 200
    xlsx_data = xlsx_preview.json()
    assert len(xlsx_data["valid_rows"]) == 1
    assert xlsx_data["valid_rows"][0]["calculated_consumption"] == 1100.0

    commit_xlsx = client.post(
        "/api/v1/readings/import/commit",
        headers=ops_h,
        json={"rows": xlsx_data["valid_rows"]},
    )
    assert commit_xlsx.status_code == 200
    assert commit_xlsx.json()["imported_count"] == 1

    import_logs = db_session.scalars(
        select(AuditLog).where(AuditLog.action == "import")
    ).all()
    assert len(import_logs) == 2
