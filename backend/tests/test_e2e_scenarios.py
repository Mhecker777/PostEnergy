from collections.abc import Generator
import statistics

from fastapi.testclient import TestClient
import pytest
from sqlalchemy import create_engine, select
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import StaticPool

from app.core.config import settings
from app.db.base import Base
import app.db.models  # noqa: F401
from app.db.models.office import Meter, MeterReading, PostOffice
from app.db.session import get_db
from app.main import app
from app.seed import seed


@pytest.fixture()
def seeded_e2e() -> Generator[tuple[TestClient, Session], None, None]:
    engine = create_engine(
        "sqlite+pysqlite:///:memory:",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
        future=True,
    )
    Base.metadata.create_all(bind=engine)
    TestingSession = sessionmaker(
        bind=engine, autocommit=False, autoflush=False, class_=Session
    )

    with TestingSession() as db:
        seed(db)

        def _override_get_db() -> Generator[Session, None, None]:
            yield db

        app.dependency_overrides[get_db] = _override_get_db
        try:
            with TestClient(app) as client:
                yield client, db
        finally:
            app.dependency_overrides.clear()


def _demo_headers(client: TestClient, role: str) -> dict[str, str]:
    resp = client.post("/api/v1/auth/demo-switch", json={"role": role})
    assert resp.status_code == 200, f"demo-switch failed for {role}: {resp.text}"
    token = resp.json()["access_token"]
    return {"Authorization": f"Bearer {token}"}


def test_e2e_all_5_roles_constructor_reading_409_and_endpoints(
    seeded_e2e: tuple[TestClient, Session],
) -> None:
    client, db = seeded_e2e

    # 1. Switch across all 5 demo roles and verify RBAC 200/403 matrix + no 500s
    staff_h = _demo_headers(client, "staff")
    manager_h = _demo_headers(client, "manager")
    ops_h = _demo_headers(client, "ops")
    regional_h = _demo_headers(client, "regional")
    admin_h = _demo_headers(client, "admin")

    # Health check
    health_resp = client.get("/api/v1/health")
    assert health_resp.status_code == 200
    assert health_resp.json()["status"] == "ok"

    # Staff & Manager scope checks
    staff_offices = client.get("/api/v1/offices", headers=staff_h)
    assert staff_offices.status_code == 200
    assert staff_offices.json()["total"] == 1
    own_office_id = staff_offices.json()["items"][0]["id"]

    other_office = db.scalar(
        select(PostOffice).where(PostOffice.id != own_office_id).limit(1)
    )
    assert other_office is not None

    assert client.get(f"/api/v1/offices/{own_office_id}", headers=staff_h).status_code == 200
    assert client.get(f"/api/v1/offices/{other_office.id}", headers=staff_h).status_code == 403
    assert client.get("/api/v1/analytics/network", headers=staff_h).status_code == 403
    assert client.get("/api/v1/admin/tariffs", headers=staff_h).status_code == 403
    assert (
        client.post(
            "/api/v1/constructor/fields",
            headers=staff_h,
            json={
                "entity_type": "post_office",
                "field_key": "forbidden_test",
                "label": "Тест",
                "field_type": "text",
            },
        ).status_code
        == 403
    )

    assert client.get("/api/v1/analytics/hr-rating", headers=manager_h).status_code == 200
    assert client.get("/api/v1/analytics/network", headers=manager_h).status_code == 403
    assert client.get("/api/v1/admin/audit-logs", headers=manager_h).status_code == 403

    # Ops checks
    assert client.get("/api/v1/analytics/network", headers=ops_h).status_code == 200
    assert client.get("/api/v1/tasks/verifications-risk", headers=ops_h).status_code == 200
    assert client.get("/api/v1/admin/audit-logs", headers=ops_h).status_code == 200
    assert client.get("/api/v1/admin/tariffs", headers=ops_h).status_code == 403
    assert (
        client.post(
            "/api/v1/constructor/fields",
            headers=ops_h,
            json={
                "entity_type": "post_office",
                "field_key": "ops_forbidden",
                "label": "Запрещено",
                "field_type": "text",
            },
        ).status_code
        == 403
    )

    # Regional checks
    assert client.get("/api/v1/analytics/network", headers=regional_h).status_code == 200
    assert client.get("/api/v1/analytics/compare", headers=regional_h).status_code == 200
    assert client.get("/api/v1/integrations/1c/accruals", headers=regional_h).status_code == 200
    assert client.get("/api/v1/admin/tariffs", headers=regional_h).status_code == 403

    # Admin checks
    assert client.get("/api/v1/admin/tariffs", headers=admin_h).status_code == 200
    assert client.get("/api/v1/admin/weather", headers=admin_h).status_code == 200
    assert client.get("/api/v1/admin/audit-logs", headers=admin_h).status_code == 200

    # 2. Constructor: create custom field (admin) -> set on office -> filter via /offices?cf_...
    cf_resp = client.post(
        "/api/v1/constructor/fields",
        headers=admin_h,
        json={
            "entity_type": "post_office",
            "field_key": "ventilation_kw",
            "label": "Мощность вентиляции",
            "field_type": "number",
            "dictionary_id": None,
            "unit": "кВт",
            "is_required": False,
            "is_filterable": True,
        },
    )
    assert cf_resp.status_code == 201, cf_resp.text

    patch_resp = client.patch(
        f"/api/v1/offices/{own_office_id}",
        headers=admin_h,
        json={"custom_fields": {"ventilation_kw": 7.5}},
    )
    assert patch_resp.status_code == 200, patch_resp.text
    assert patch_resp.json()["custom_fields"]["ventilation_kw"] == 7.5

    filtered_offices = client.get(
        "/api/v1/offices?cf_ventilation_kw=7.5", headers=admin_h
    )
    assert filtered_offices.status_code == 200
    filtered_items = filtered_offices.json()["items"]
    assert any(item["id"] == own_office_id for item in filtered_items)
    assert all(item["custom_fields"].get("ventilation_kw") == 7.5 for item in filtered_items)

    # 3. Reading with >3x typo -> 409 POSSIBLE_TYPO -> confirm_anomaly=True -> anomaly + audit_logs
    meter = db.scalar(
        select(Meter).where(
            Meter.post_office_id == own_office_id,
            Meter.resource_type == "electricity",
            Meter.is_active.is_(True),
        )
    )
    assert meter is not None

    hist_readings = db.scalars(
        select(MeterReading)
        .where(MeterReading.meter_id == meter.id)
        .order_by(MeterReading.period_year.desc(), MeterReading.period_month.desc())
        .limit(6)
    ).all()
    assert len(hist_readings) >= 2
    latest = hist_readings[0]
    avg_6m = statistics.mean(float(r.consumption) for r in hist_readings if float(r.consumption) > 0)
    next_year = latest.period_year + 1 if latest.period_month == 12 else latest.period_year
    next_month = 1 if latest.period_month == 12 else latest.period_month + 1
    next_date = f"{next_year}-{next_month:02d}-25"
    extreme_val = round(float(latest.value_cumulative) + avg_6m * 5.0, 2)

    typo_resp = client.post(
        "/api/v1/readings",
        headers=staff_h,
        json={
            "meter_id": meter.id,
            "period_year": next_year,
            "period_month": next_month,
            "reading_date": next_date,
            "value_cumulative": extreme_val,
            "is_counter_reset": False,
            "confirm_anomaly": False,
            "validation_note": None,
            "source": "manual",
        },
    )
    assert typo_resp.status_code == 409, typo_resp.text
    assert typo_resp.json()["code"] == "POSSIBLE_TYPO"

    confirm_resp = client.post(
        "/api/v1/readings",
        headers=staff_h,
        json={
            "meter_id": meter.id,
            "period_year": next_year,
            "period_month": next_month,
            "reading_date": next_date,
            "value_cumulative": extreme_val,
            "is_counter_reset": False,
            "confirm_anomaly": True,
            "validation_note": "Тест E2E: подтверждено после осмотра щитка",
            "source": "manual",
        },
    )
    assert confirm_resp.status_code == 201, confirm_resp.text
    confirm_json = confirm_resp.json()
    assert confirm_json["reading"]["validation_status"] == "warning_confirmed"
    assert len(confirm_json["recalculated_anomalies"]) >= 1

    audit_resp = client.get(
        "/api/v1/admin/audit-logs?entity_type=meter_reading",
        headers=admin_h,
    )
    assert audit_resp.status_code == 200
    assert any(log["action"] == "confirm_anomaly" for log in audit_resp.json())

    # 4. Smoke calls across map, what-if simulator, AI chat, 1C export and 1C JSON API
    map_resp = client.get("/api/v1/map/offices", headers=ops_h)
    assert map_resp.status_code == 200
    assert map_resp.json()["summary"]["total"] == 30
    assert len(map_resp.json()["regions"]) == 4

    whatif_resp = client.post(
        "/api/v1/analytics/what-if",
        headers=regional_h,
        json={
            "scope": "network",
            "region_id": None,
            "post_office_id": None,
            "measures": {
                "led_upgrade": 60,
                "night_heating": 40,
                "fix_leaks": 80,
                "motion_sensors": 30,
                "pc_signage_schedule": 50,
            },
        },
    )
    assert whatif_resp.status_code == 200, whatif_resp.text
    assert whatif_resp.json()["saving_year_rub"] > 0
    assert len(whatif_resp.json()["by_resource"]) == 4

    ai_resp = client.post(
        "/api/v1/ai/chat",
        headers=ops_h,
        json={
            "message": "Почему здесь перерасход и что сделать в первую очередь?",
            "history": [],
            "screen_context": {
                "page": "office_detail",
                "office_id": own_office_id,
                "region_id": 1,
                "filters": {},
                "period": "2026-11",
            },
        },
    )
    assert ai_resp.status_code == 200, ai_resp.text
    ai_json = ai_resp.json()
    assert ai_json["answer_md"]
    assert ai_json["context_label"]
    assert len(ai_json["sources"]) >= 1

    csv_resp = client.get("/api/v1/export/readings-1c.csv", headers=admin_h)
    assert csv_resp.status_code == 200
    assert csv_resp.content.startswith(b"\xef\xbb\xbf")
    assert b";" in csv_resp.content

    one_c_resp = client.get(
        "/api/v1/integrations/1c/accruals",
        headers={"X-API-Key": settings.API_1C_TOKEN},
    )
    assert one_c_resp.status_code == 200
    assert one_c_resp.json()["total_amount_rub"] > 0
