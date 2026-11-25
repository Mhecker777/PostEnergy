from collections.abc import Generator
from datetime import date
from decimal import Decimal
from pathlib import Path

from fastapi.testclient import TestClient
import pytest
from sqlalchemy import create_engine, select
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import StaticPool

from app.core.config import settings
from app.core.security import create_access_token, hash_password
from app.db.base import Base
from app.db.models.analytics import Anomaly, Recommendation
from app.db.models.constructor import CustomFieldDefinition
from app.db.models.geo import Region
from app.db.models.office import Meter, MeterReading, PostOffice
from app.db.models.user import AuditLog, User
from app.db.session import get_db
from app.main import app


@pytest.fixture()
def db_session(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Generator[Session, None, None]:
    monkeypatch.setattr(settings, "UPLOADS_DIR", str(tmp_path / "uploads"))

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
        msk = Region(
            code="MSK",
            name="Москва",
            center_lat=55.7558,
            center_lon=37.6173,
            default_zoom=10,
        )
        ekb = Region(
            code="EKB",
            name="Екатеринбург",
            center_lat=56.8389,
            center_lon=60.6057,
            default_zoom=10,
        )
        session.add_all([msk, ekb])
        session.flush()

        cf_led = CustomFieldDefinition(
            entity_type="post_office",
            field_key="has_led",
            label="LED-освещение",
            field_type="boolean",
            is_filterable=True,
            is_active=True,
        )
        session.add(cf_led)

        office1 = PostOffice(
            postal_code="101000",
            name="ОПС №101000",
            region_id=msk.id,
            office_type_code="urban",
            address="г. Москва, ул. Мясницкая, 26",
            lat=55.7623,
            lon=37.6383,
            area_m2=100.0,
            floors=1,
            work_schedule="Пн-Сб 08:00-20:00",
            monthly_visitors=5000,
            heating_type="central",
            custom_fields={"has_led": False},
        )
        office2 = PostOffice(
            postal_code="620014",
            name="ОПС №620014",
            region_id=ekb.id,
            office_type_code="urban",
            address="г. Екатеринбург, ул. Малышева, 15",
            lat=56.8348,
            lon=60.5912,
            area_m2=120.0,
            floors=1,
            work_schedule="Пн-Сб 08:00-20:00",
            monthly_visitors=4500,
            heating_type="central",
            custom_fields={"has_led": True},
        )
        session.add_all([office1, office2])
        session.flush()

        meter1 = Meter(
            post_office_id=office1.id,
            resource_type="electricity",
            serial_number="EL-101000",
            unit="кВт·ч",
            installed_at=date(2024, 1, 1),
            verification_interval_months=72,
            next_verification_date=date(2030, 1, 1),
        )
        meter2 = Meter(
            post_office_id=office2.id,
            resource_type="electricity",
            serial_number="EL-620014",
            unit="кВт·ч",
            installed_at=date(2024, 1, 1),
            verification_interval_months=72,
            next_verification_date=date(2030, 1, 1),
        )
        session.add_all([meter1, meter2])
        session.flush()

        session.add_all(
            [
                MeterReading(
                    meter_id=meter1.id,
                    post_office_id=office1.id,
                    period_year=2026,
                    period_month=11,
                    reading_date=date(2026, 11, 24),
                    value_cumulative=Decimal("10000.000"),
                    consumption=Decimal("1500.000"),
                    cost_rub=Decimal("12900.00"),
                ),
                MeterReading(
                    meter_id=meter2.id,
                    post_office_id=office2.id,
                    period_year=2026,
                    period_month=11,
                    reading_date=date(2026, 11, 24),
                    value_cumulative=Decimal("8000.000"),
                    consumption=Decimal("900.000"),
                    cost_rub=Decimal("6390.00"),
                ),
            ]
        )

        anom = Anomaly(
            post_office_id=office1.id,
            resource_type="electricity",
            period_year=2026,
            period_month=11,
            anomaly_type="electric_overuse",
            severity="critical",
            is_safety_alert=True,
            actual_value=15.0,
            baseline_value=10.0,
            deviation_pct=50.0,
            overpay_rub_month=Decimal("4300.00"),
            explanation_text="Перерасход ЭЭ",
            norm_ref="261-ФЗ",
        )
        session.add(anom)
        session.flush()

        session.add(
            Recommendation(
                post_office_id=office1.id,
                anomaly_id=anom.id,
                measure_code="led_upgrade",
                title="Замена на LED",
                explanation_text="Заменить лампы на LED",
                action_steps_json=["Шаг 1"],
                saving_rub_month=Decimal("4300.00"),
                saving_rub_year=Decimal("51600.00"),
                capex_rub=Decimal("25000.00"),
                payback_months=5.8,
                norm_ref="261-ФЗ",
            )
        )

        pw = hash_password("demo1234")
        session.add_all(
            [
                User(
                    email="admin@post-energy.ru",
                    password_hash=pw,
                    full_name="Админ",
                    role="admin",
                    is_demo=True,
                ),
                User(
                    email="regional@post-energy.ru",
                    password_hash=pw,
                    full_name="Региональный",
                    role="regional",
                    region_id=ekb.id,
                    is_demo=True,
                ),
                User(
                    email="manager@post-energy.ru",
                    password_hash=pw,
                    full_name="Руководитель",
                    role="manager",
                    region_id=msk.id,
                    post_office_id=office1.id,
                    is_demo=True,
                ),
                User(
                    email="staff@post-energy.ru",
                    password_hash=pw,
                    full_name="Сотрудник",
                    role="staff",
                    region_id=msk.id,
                    post_office_id=office1.id,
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


def test_offices_crud_and_custom_field_filter(db_session: Session) -> None:
    client = TestClient(app)
    admin_h = _headers(db_session, "admin")
    regional_h = _headers(db_session, "regional")
    manager_h = _headers(db_session, "manager")
    staff_h = _headers(db_session, "staff")

    # Filter by custom field cf_has_led=true
    filtered = client.get(
        "/api/v1/offices", headers=admin_h, params={"cf_has_led": "true"}
    )
    assert filtered.status_code == 200
    assert filtered.json()["total"] == 1
    assert filtered.json()["items"][0]["postal_code"] == "620014"

    # Non-whitelisted cf_* parameter rejected
    bad_cf = client.get(
        "/api/v1/offices", headers=admin_h, params={"cf_unknown": "1"}
    )
    assert bad_cf.status_code == 422

    # RBAC scope: staff sees only their own office
    staff_list = client.get("/api/v1/offices", headers=staff_h)
    assert staff_list.status_code == 200
    assert staff_list.json()["total"] == 1
    assert staff_list.json()["items"][0]["postal_code"] == "101000"

    # regional cannot create office in MSK (region_id=1), only in EKB (region_id=2)
    msk = db_session.scalar(select(Region).where(Region.code == "MSK"))
    ekb = db_session.scalar(select(Region).where(Region.code == "EKB"))
    assert msk is not None and ekb is not None

    denied_create = client.post(
        "/api/v1/offices",
        headers=regional_h,
        json={
            "postal_code": "109000",
            "name": "Новое ОПС Москва",
            "region_id": msk.id,
            "office_type_code": "urban",
            "address": "г. Москва, ул. Новая, 1",
            "lat": 55.75,
            "lon": 37.62,
            "area_m2": 95.0,
            "floors": 1,
            "work_schedule": "08:00-20:00",
            "monthly_visitors": 3000,
            "heating_type": "central",
            "custom_fields": {"has_led": True},
        },
    )
    assert denied_create.status_code == 403

    created = client.post(
        "/api/v1/offices",
        headers=regional_h,
        json={
            "postal_code": "620099",
            "name": "ОПС №620099 Академическое",
            "region_id": ekb.id,
            "office_type_code": "urban",
            "address": "г. Екатеринбург, ул. Вильгельма де Геннина, 31",
            "lat": 56.787,
            "lon": 60.525,
            "area_m2": 105.0,
            "floors": 1,
            "work_schedule": "08:00-20:00",
            "monthly_visitors": 3400,
            "heating_type": "central",
            "custom_fields": {"has_led": True},
        },
    )
    assert created.status_code == 201
    created_id = created.json()["id"]

    # Detail
    detail = client.get(f"/api/v1/offices/{created_id}", headers=admin_h)
    assert detail.status_code == 200
    assert detail.json()["postal_code"] == "620099"
    assert detail.json()["custom_fields"] == {"has_led": True}

    # manager can update schedule/contacts on own office, NOT area_m2
    office1 = db_session.scalar(
        select(PostOffice).where(PostOffice.postal_code == "101000")
    )
    assert office1 is not None
    assert (
        client.patch(
            f"/api/v1/offices/{office1.id}",
            headers=manager_h,
            json={"area_m2": 999.0},
        ).status_code
        == 403
    )
    ok_patch = client.patch(
        f"/api/v1/offices/{office1.id}",
        headers=manager_h,
        json={"work_schedule": "Пн-Вс 09:00-21:00", "manager_name": "Иванова И.И."},
    )
    assert ok_patch.status_code == 200
    assert ok_patch.json()["work_schedule"] == "Пн-Вс 09:00-21:00"

    # Audit logs written for create and update
    audit_entries = db_session.scalars(
        select(AuditLog).where(AuditLog.entity_type == "post_office")
    ).all()
    assert len(audit_entries) == 2


def test_office_photo_upload_validation(db_session: Session) -> None:
    client = TestClient(app)
    manager_h = _headers(db_session, "manager")
    office1 = db_session.scalar(
        select(PostOffice).where(PostOffice.postal_code == "101000")
    )
    assert office1 is not None

    # Valid PNG magic bytes
    png_bytes = b"\x89PNG\r\n\x1a\n" + b"\x00" * 64
    ok_upload = client.post(
        f"/api/v1/offices/{office1.id}/photos",
        headers=manager_h,
        files={"file": ("facade.png", png_bytes, "image/png")},
    )
    assert ok_upload.status_code == 200
    body = ok_upload.json()
    assert body["url"].startswith("/uploads/offices/")
    assert body["url"].endswith(".png")
    assert len(body["photos"]) == 1

    saved_name = Path(body["url"]).name
    assert (Path(settings.UPLOADS_DIR) / "offices" / saved_name).exists()

    # Invalid MIME type -> 400
    bad_mime = client.post(
        f"/api/v1/offices/{office1.id}/photos",
        headers=manager_h,
        files={"file": ("script.txt", b"hello", "text/plain")},
    )
    assert bad_mime.status_code == 400

    # Spoofed magic bytes -> 400
    spoofed = client.post(
        f"/api/v1/offices/{office1.id}/photos",
        headers=manager_h,
        files={"file": ("fake.png", b"not-a-real-png", "image/png")},
    )
    assert spoofed.status_code == 400

    # Oversized (>5 MB) -> 413
    too_big = b"\x89PNG\r\n\x1a\n" + b"\x00" * (5 * 1024 * 1024 + 10)
    oversized = client.post(
        f"/api/v1/offices/{office1.id}/photos",
        headers=manager_h,
        files={"file": ("huge.png", too_big, "image/png")},
    )
    assert oversized.status_code == 413


def test_map_offices_slice_and_only_problems_filter(db_session: Session) -> None:
    client = TestClient(app)
    admin_h = _headers(db_session, "admin")

    resp = client.get("/api/v1/map/offices", headers=admin_h)
    assert resp.status_code == 200
    data = resp.json()

    assert len(data["regions"]) == 2
    assert data["summary"] == {"total": 2, "critical": 1, "warning": 0, "ok": 1}
    assert len(data["offices"]) == 2

    by_code = {o["postal_code"]: o for o in data["offices"]}
    assert by_code["101000"]["status"] == "critical"
    assert by_code["101000"]["is_safety_alert"] is True
    assert by_code["101000"]["potential_saving_rub_month"] == 4300.0
    assert by_code["101000"]["top_problem_title"] is not None
    assert by_code["620014"]["status"] == "ok"

    # only_problems=true returns only critical/warning points, keeps summary accurate
    problems_only = client.get(
        "/api/v1/map/offices",
        headers=admin_h,
        params={"only_problems": "true"},
    )
    assert problems_only.status_code == 200
    p_data = problems_only.json()
    assert len(p_data["offices"]) == 1
    assert p_data["offices"][0]["postal_code"] == "101000"
    assert p_data["summary"]["total"] == 2


def test_create_office_with_initial_meters_and_staff_credentials(
    db_session: Session,
) -> None:
    client = TestClient(app)
    admin_h = _headers(db_session, "admin")
    manager_h = _headers(db_session, "manager")
    msk = db_session.scalar(select(Region).where(Region.code == "MSK"))
    assert msk is not None

    # Create office with full settings and 2 initial meters
    created_resp = client.post(
        "/api/v1/offices",
        headers=admin_h,
        json={
            "postal_code": "109123",
            "name": "ОПС №109123 Новое",
            "region_id": msk.id,
            "office_type_code": "urban",
            "address": "г. Москва, Волгоградский пр., 10",
            "lat": 55.725,
            "lon": 37.685,
            "area_m2": 120.0,
            "floors": 2,
            "work_schedule": "Пн-Вс 08:00-20:00",
            "monthly_visitors": 5100,
            "heating_type": "central",
            "manager_name": "Смирнова А.А.",
            "engineer_name": "Волков П.И.",
            "custom_fields": {"has_led": True},
            "initial_meters": [
                {
                    "resource_type": "electricity",
                    "serial_number": "EL-109123-01",
                    "unit": "кВт·ч",
                    "installed_at": "2026-11-25",
                    "verification_interval_months": 72,
                    "next_verification_date": "2028-06-15",
                },
                {
                    "resource_type": "water",
                    "serial_number": "WA-109123-02",
                    "unit": "м³",
                    "installed_at": "2026-11-25",
                    "verification_interval_months": 48,
                    "next_verification_date": "2028-06-15",
                },
            ],
        },
    )
    assert created_resp.status_code == 201
    created = created_resp.json()
    assert created["manager_name"] == "Смирнова А.А."
    assert created["engineer_name"] == "Волков П.И."
    assert len(created["meters"]) == 2

    new_office_id = created["id"]

    # Create manager and staff credentials for the new office
    mgr_cred = client.post(
        f"/api/v1/offices/{new_office_id}/staff",
        headers=admin_h,
        json={"full_name": "Смирнова А.А.", "role": "manager"},
    )
    assert mgr_cred.status_code == 201
    mgr_data = mgr_cred.json()
    assert mgr_data["email"].startswith("manager.109123@")
    assert len(mgr_data["password"]) >= 6

    # Manager can actually log in with the returned email & password
    login_mgr = client.post(
        "/api/v1/auth/login",
        json={"email": mgr_data["email"], "password": mgr_data["password"]},
    )
    assert login_mgr.status_code == 200
    assert login_mgr.json()["user"]["post_office_id"] == new_office_id

    # Existing manager of office 101000 cannot create another manager (only staff)
    office_101000 = db_session.scalar(
        select(PostOffice).where(PostOffice.postal_code == "101000")
    )
    assert office_101000 is not None
    denied_mgr = client.post(
        f"/api/v1/offices/{office_101000.id}/staff",
        headers=manager_h,
        json={"full_name": "Другой Руководитель", "role": "manager"},
    )
    assert denied_mgr.status_code == 403

    # List staff returns demo_password for demo users on 101000
    staff_101 = client.get(
        f"/api/v1/offices/{office_101000.id}/staff",
        headers=admin_h,
    )
    assert staff_101.status_code == 200
    assert any(u["demo_password"] == "demo1234" for u in staff_101.json())

    # Reset password for newly created manager issues working new password
    reset_resp = client.post(
        f"/api/v1/offices/{new_office_id}/staff/{mgr_data['user']['id']}/reset-password",
        headers=admin_h,
        json={},
    )
    assert reset_resp.status_code == 200
    new_pw = reset_resp.json()["password"]
    assert (
        client.post(
            "/api/v1/auth/login",
            json={"email": mgr_data["email"], "password": new_pw},
        ).status_code
        == 200
    )
