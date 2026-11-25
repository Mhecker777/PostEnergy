from collections.abc import Generator
from datetime import date
from decimal import Decimal
import io

from fastapi.testclient import TestClient
import httpx
import openpyxl
import pytest
from sqlalchemy import create_engine, select
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import StaticPool

from app.core.config import settings
from app.core.security import create_access_token, hash_password
from app.db.base import Base
from app.db.models.analytics import Recommendation
from app.db.models.constructor import CustomFieldDefinition
from app.db.models.geo import Region, Tariff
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
        ekb = Region(
            code="EKB",
            name="Екатеринбург",
            center_lat=56.8389,
            center_lon=60.6057,
            default_zoom=10,
        )
        msk = Region(
            code="MSK",
            name="Москва",
            center_lat=55.7558,
            center_lon=37.6173,
            default_zoom=10,
        )
        session.add_all([ekb, msk])
        session.flush()

        session.add_all(
            [
                Tariff(
                    region_id=ekb.id,
                    resource_type="electricity",
                    unit="кВт·ч",
                    rate_rub=Decimal("7.10"),
                    effective_from=date(2025, 1, 1),
                ),
                CustomFieldDefinition(
                    entity_type="post_office",
                    field_key="has_led_lighting",
                    label="LED-освещение",
                    field_type="boolean",
                    is_filterable=True,
                    is_active=True,
                ),
            ]
        )

        office_ekb = PostOffice(
            postal_code="620014",
            name="ОПС №620014",
            region_id=ekb.id,
            office_type_code="urban",
            address="г. Екатеринбург, ул. Малышева, 15",
            lat=56.8348,
            lon=60.5912,
            area_m2=128.0,
            floors=1,
            work_schedule="08:00-20:00",
            monthly_visitors=4900,
            heating_type="central",
            custom_fields={"has_led_lighting": True},
        )
        office_msk = PostOffice(
            postal_code="101000",
            name="ОПС №101000",
            region_id=msk.id,
            office_type_code="flagship",
            address="г. Москва, ул. Мясницкая, 26",
            lat=55.7623,
            lon=37.6383,
            area_m2=290.0,
            floors=2,
            work_schedule="08:00-22:00",
            monthly_visitors=12400,
            heating_type="central",
            custom_fields={"has_led_lighting": False},
        )
        session.add_all([office_ekb, office_msk])
        session.flush()

        meter_ekb = Meter(
            post_office_id=office_ekb.id,
            resource_type="electricity",
            serial_number="EL-620014",
            unit="кВт·ч",
            installed_at=date(2024, 1, 1),
            verification_interval_months=72,
            next_verification_date=date(2030, 1, 1),
            is_active=True,
        )
        session.add(meter_ekb)
        session.flush()

        session.add(
            MeterReading(
                meter_id=meter_ekb.id,
                post_office_id=office_ekb.id,
                period_year=2026,
                period_month=10,
                reading_date=date(2026, 10, 24),
                value_cumulative=Decimal("10000.000"),
                consumption=Decimal("1400.000"),
                cost_rub=Decimal("9940.00"),
                source="seed",
            )
        )
        session.add(
            Recommendation(
                post_office_id=office_ekb.id,
                measure_code="night_heating",
                title="Балансировка ИТП",
                explanation_text="Устранить перетоп",
                action_steps_json=["Шаг 1"],
                saving_rub_month=Decimal("5000.00"),
                saving_rub_year=Decimal("35000.00"),
                capex_rub=Decimal("18000.00"),
                payback_months=3.6,
                norm_ref="261-ФЗ",
            )
        )

        pw = hash_password("demo1234")
        admin = User(
            email="admin@post-energy.ru",
            password_hash=pw,
            full_name="Администратор",
            role="admin",
            is_demo=True,
        )
        regional = User(
            email="regional@post-energy.ru",
            password_hash=pw,
            full_name="Региональный ЕКБ",
            role="regional",
            region_id=ekb.id,
            is_demo=True,
        )
        ops = User(
            email="ops@post-energy.ru",
            password_hash=pw,
            full_name="Инженер",
            role="ops",
            is_demo=True,
        )
        staff = User(
            email="staff@post-energy.ru",
            password_hash=pw,
            full_name="Сотрудник",
            role="staff",
            region_id=ekb.id,
            post_office_id=office_ekb.id,
            is_demo=True,
        )
        session.add_all([admin, regional, ops, staff])
        session.flush()

        session.add_all(
            [
                AuditLog(
                    user_id=admin.id,
                    user_role="admin",
                    action="create",
                    entity_type="tariff",
                    entity_id=1,
                    diff_json={"new": {"rate": 7.1}},
                ),
                AuditLog(
                    user_id=regional.id,
                    user_role="regional",
                    action="update",
                    entity_type="post_office",
                    entity_id=office_ekb.id,
                    diff_json={"new": {"floors": 1}},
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


def test_exports_xlsx_and_utf8_bom_csv(db_session: Session) -> None:
    client = TestClient(app)
    admin_h = _headers(db_session, "admin")

    # 1. offices.xlsx includes active custom field column
    offices_resp = client.get("/api/v1/export/offices.xlsx", headers=admin_h)
    assert offices_resp.status_code == 200
    wb_off = openpyxl.load_workbook(io.BytesIO(offices_resp.content))
    ws_off = wb_off.active
    assert ws_off is not None
    headers = [cell.value for cell in ws_off[1]]
    assert "Индекс" in headers
    assert "LED-освещение" in headers
    assert ws_off.max_row == 3  # header + 2 offices

    # 2. readings-1c.csv has UTF-8 BOM and semicolon delimiter
    csv_resp = client.get("/api/v1/export/readings-1c.csv", headers=admin_h)
    assert csv_resp.status_code == 200
    assert csv_resp.content.startswith(b"\xef\xbb\xbf")
    csv_text = csv_resp.content.decode("utf-8-sig")
    lines = [line for line in csv_text.splitlines() if line]
    assert len(lines) == 2
    assert ";" in lines[0]
    assert "Индекс ОПС;Наименование ОПС" in lines[0]
    assert "620014" in lines[1]

    # 3. recommendations.xlsx
    rec_resp = client.get("/api/v1/export/recommendations.xlsx", headers=admin_h)
    assert rec_resp.status_code == 200
    wb_rec = openpyxl.load_workbook(io.BytesIO(rec_resp.content))
    ws_rec = wb_rec.active
    assert ws_rec is not None
    assert ws_rec.max_row == 2
    assert ws_rec[2][2].value == "night_heating"


def test_1c_integrations_auth_accruals_and_swagger(db_session: Session) -> None:
    client = TestClient(app)
    staff_h = _headers(db_session, "staff")
    regional_h = _headers(db_session, "regional")

    # Wrong or missing X-API-Key -> 401
    assert client.get("/api/v1/integrations/1c/accruals").status_code == 401
    assert (
        client.get(
            "/api/v1/integrations/1c/accruals",
            headers={"X-API-Key": "invalid-secret"},
        ).status_code
        == 401
    )

    # staff JWT -> 403
    assert (
        client.get("/api/v1/integrations/1c/accruals", headers=staff_h).status_code
        == 403
    )

    # Valid X-API-Key -> 200
    ok_resp = client.get(
        "/api/v1/integrations/1c/accruals",
        headers={"X-API-Key": settings.API_1C_TOKEN},
    )
    assert ok_resp.status_code == 200
    accruals = ok_resp.json()
    assert accruals["period"] == "2026-10"
    assert accruals["total_amount_rub"] == 9940.0
    assert accruals["items"][0]["postal_code"] == "620014"

    # regional JWT -> 200
    assert (
        client.get(
            "/api/v1/integrations/1c/accruals", headers=regional_h
        ).status_code
        == 200
    )

    # POST /integrations/1c/readings via X-API-Key
    ingest = client.post(
        "/api/v1/integrations/1c/readings",
        headers={"X-API-Key": settings.API_1C_TOKEN},
        json={
            "readings": [
                {
                    "postal_code": "620014",
                    "resource_type": "electricity",
                    "period_year": 2026,
                    "period_month": 11,
                    "reading_date": "2026-11-24",
                    "value_cumulative": 11450.0,
                }
            ]
        },
    )
    assert ingest.status_code == 200
    assert ingest.json()["accepted_count"] == 1
    assert ingest.json()["errors"] == []

    # OpenAPI schema documents 1C Integration tag
    openapi = client.get("/api/openapi.json").json()
    accruals_op = openapi["paths"]["/api/v1/integrations/1c/accruals"]["get"]
    assert "1C Integration" in accruals_op["tags"]


def test_admin_tariffs_weather_sync_and_audit_logs_rbac(
    db_session: Session, monkeypatch: pytest.MonkeyPatch
) -> None:
    client = TestClient(app)
    admin_h = _headers(db_session, "admin")
    ops_h = _headers(db_session, "ops")
    regional_h = _headers(db_session, "regional")
    staff_h = _headers(db_session, "staff")

    ekb = db_session.scalar(select(Region).where(Region.code == "EKB"))
    assert ekb is not None

    # Tariffs: admin only
    assert client.get("/api/v1/admin/tariffs", headers=ops_h).status_code == 403
    tariff_post = client.post(
        "/api/v1/admin/tariffs",
        headers=admin_h,
        json={
            "region_id": ekb.id,
            "resource_type": "heat",
            "unit": "Гкал",
            "rate_rub": 2850.0,
            "effective_from": "2026-01-01",
        },
    )
    assert tariff_post.status_code == 201
    assert len(client.get("/api/v1/admin/tariffs", headers=admin_h).json()) == 2

    # Weather manual upsert recalculates GSOP
    w_post = client.post(
        "/api/v1/admin/weather",
        headers=admin_h,
        json={
            "region_id": ekb.id,
            "year": 2026,
            "month": 11,
            "avg_temp_c": -9.5,
            "days_in_month": 30,
            "source": "manual",
        },
    )
    assert w_post.status_code == 201
    assert w_post.json()["hdd_gsop"] == 885.0

    # Open-Meteo sync fallback on timeout (no 500!)
    class FailingClient:
        def __init__(self, timeout: float = 6.0) -> None:
            pass

        def __enter__(self) -> "FailingClient":
            return self

        def __exit__(self, *args: object) -> None:
            return None

        def get(self, url: str, params: dict[str, object]) -> httpx.Response:
            raise httpx.ReadTimeout("timeout")

    monkeypatch.setattr(httpx, "Client", FailingClient)
    sync_resp = client.post(
        "/api/v1/admin/weather/sync-open-meteo",
        headers=admin_h,
        params={"year": 2026, "month": 11},
    )
    assert sync_resp.status_code == 200
    assert sync_resp.json()["mode"] == "fallback"
    assert sync_resp.json()["fallback_regions"] == 2

    # Audit logs RBAC: admin/ops/regional -> 200, staff -> 403
    assert client.get("/api/v1/admin/audit-logs", headers=staff_h).status_code == 403
    admin_logs = client.get("/api/v1/admin/audit-logs", headers=admin_h)
    ops_logs = client.get("/api/v1/admin/audit-logs", headers=ops_h)
    reg_logs = client.get("/api/v1/admin/audit-logs", headers=regional_h)
    assert admin_logs.status_code == 200
    assert ops_logs.status_code == 200
    assert reg_logs.status_code == 200
    assert len(admin_logs.json()) >= 4
    assert len(reg_logs.json()) == 1
