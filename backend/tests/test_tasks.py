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
from app.db.models.constructor import CustomFieldDefinition
from app.db.models.geo import Region
from app.db.models.office import Meter, MeterReading, PostOffice
from app.db.models.user import AuditLog, User
from app.db.session import get_db
from app.main import app


@pytest.fixture()
def db_session(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> Generator[Session, None, None]:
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
        krd = Region(
            code="KRD",
            name="Краснодар",
            center_lat=45.0355,
            center_lon=38.9753,
            default_zoom=10,
        )
        session.add_all([msk, krd])
        session.flush()

        office_msk = PostOffice(
            postal_code="141000",
            name="ОПС №141000 Мытищи",
            region_id=msk.id,
            office_type_code="urban",
            address="г. Мытищи, Новомытищинский пр-т, 30",
            lat=55.9105,
            lon=37.7364,
            area_m2=125.0,
            floors=1,
            work_schedule="08:00-20:00",
            monthly_visitors=4800,
            heating_type="central",
        )
        office_krd = PostOffice(
            postal_code="350000",
            name="ОПС №350000 Краснодар",
            region_id=krd.id,
            office_type_code="flagship",
            address="г. Краснодар, ул. Красная, 72",
            lat=45.0328,
            lon=38.9762,
            area_m2=230.0,
            floors=2,
            work_schedule="08:00-21:00",
            monthly_visitors=9400,
            heating_type="central",
        )
        session.add_all([office_msk, office_krd])
        session.flush()

        session.add(
            CustomFieldDefinition(
                entity_type="maintenance_task",
                field_key="urgency_note",
                label="Срочность",
                field_type="text",
                is_active=True,
            )
        )

        # Overdue meter (5 days overdue relative to 2026-11-24)
        overdue_meter = Meter(
            post_office_id=office_msk.id,
            resource_type="heat",
            serial_number="HT-141000",
            unit="Гкал",
            installed_at=date(2020, 1, 1),
            verification_interval_months=48,
            next_verification_date=date(2026, 11, 19),
            is_active=True,
        )
        # Due soon meter (11 days left relative to 2026-11-24)
        due_soon_meter = Meter(
            post_office_id=office_krd.id,
            resource_type="water",
            serial_number="WT-350000",
            unit="м³",
            installed_at=date(2022, 1, 1),
            verification_interval_months=48,
            next_verification_date=date(2026, 12, 5),
            is_active=True,
        )
        # Healthy meter (should not appear in verifications-risk)
        ok_meter = Meter(
            post_office_id=office_krd.id,
            resource_type="electricity",
            serial_number="EL-350000",
            unit="кВт·ч",
            installed_at=date(2024, 1, 1),
            verification_interval_months=72,
            next_verification_date=date(2030, 1, 1),
            is_active=True,
        )
        session.add_all([overdue_meter, due_soon_meter, ok_meter])
        session.flush()

        # 6-month avg cost: overdue_meter = 12000 -> risk 6000; due_soon_meter = 4000 -> risk 2000
        for m in range(5, 11):
            session.add_all(
                [
                    MeterReading(
                        meter_id=overdue_meter.id,
                        post_office_id=office_msk.id,
                        period_year=2026,
                        period_month=m,
                        reading_date=date(2026, m, 24),
                        value_cumulative=Decimal(str(m * 10)),
                        consumption=Decimal("4.000"),
                        cost_rub=Decimal("12000.00"),
                    ),
                    MeterReading(
                        meter_id=due_soon_meter.id,
                        post_office_id=office_krd.id,
                        period_year=2026,
                        period_month=m,
                        reading_date=date(2026, m, 24),
                        value_cumulative=Decimal(str(m * 20)),
                        consumption=Decimal("40.000"),
                        cost_rub=Decimal("4000.00"),
                    ),
                ]
            )

        pw = hash_password("demo1234")
        session.add_all(
            [
                User(
                    email="staff@post-energy.ru",
                    password_hash=pw,
                    full_name="Сотрудник",
                    role="staff",
                    region_id=msk.id,
                    post_office_id=office_msk.id,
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


def test_staff_repair_create_to_forbidden_and_close_with_cost(
    db_session: Session,
) -> None:
    client = TestClient(app)
    staff_h = _headers(db_session, "staff")
    ops_h = _headers(db_session, "ops")

    office_msk = db_session.scalar(
        select(PostOffice).where(PostOffice.postal_code == "141000")
    )
    office_krd = db_session.scalar(
        select(PostOffice).where(PostOffice.postal_code == "350000")
    )
    assert office_msk is not None and office_krd is not None

    # staff cannot create 'to' task -> 403
    denied_to = client.post(
        "/api/v1/tasks",
        headers=staff_h,
        json={
            "post_office_id": office_msk.id,
            "task_type_code": "to",
            "title": "Плановое ТО ИТП",
            "due_date": "2026-11-30",
        },
    )
    assert denied_to.status_code == 403

    # staff cannot create repair on foreign office -> 403
    denied_foreign = client.post(
        "/api/v1/tasks",
        headers=staff_h,
        json={
            "post_office_id": office_krd.id,
            "task_type_code": "repair",
            "title": "Починить кран",
            "due_date": "2026-11-28",
        },
    )
    assert denied_foreign.status_code == 403

    # staff creates repair request with custom_fields on own office -> 201
    created = client.post(
        "/api/v1/tasks",
        headers=staff_h,
        json={
            "post_office_id": office_msk.id,
            "task_type_code": "repair",
            "title": "Течь батареи в клиентском зале",
            "contractor_name": "ООО «ТеплоСервис»",
            "due_date": "2026-11-28",
            "estimated_cost_rub": 5000.0,
            "custom_fields": {"urgency_note": "Срочно сегодня"},
        },
    )
    assert created.status_code == 201
    task_id = created.json()["id"]
    assert created.json()["custom_fields"] == {"urgency_note": "Срочно сегодня"}

    # ops lists tasks with filters
    listed = client.get(
        "/api/v1/tasks",
        headers=ops_h,
        params={
            "task_type_code": "repair",
            "contractor_name": "ТеплоСервис",
            "date_from": "2026-11-01",
            "date_to": "2026-11-30",
        },
    )
    assert listed.status_code == 200
    assert len(listed.json()) == 1

    # upload proof photo
    png_bytes = b"\x89PNG\r\n\x1a\n" + b"\x00" * 32
    proof_resp = client.post(
        f"/api/v1/tasks/{task_id}/proof-photo",
        headers=staff_h,
        files={"file": ("proof.png", png_bytes, "image/png")},
    )
    assert proof_resp.status_code == 200
    proof_url = proof_resp.json()["proof_photo_url"]
    assert proof_url.startswith("/uploads/tasks/")
    assert (Path(settings.UPLOADS_DIR) / "tasks" / Path(proof_url).name).exists()

    # mark task done with actual_cost_rub -> auto sets completed_at + writes audit log
    patched = client.patch(
        f"/api/v1/tasks/{task_id}",
        headers=ops_h,
        json={"status": "done", "actual_cost_rub": 4200.5},
    )
    assert patched.status_code == 200
    patched_data = patched.json()
    assert patched_data["status"] == "done"
    assert patched_data["actual_cost_rub"] == 4200.5
    assert patched_data["completed_at"] is not None

    audit_entries = db_session.scalars(
        select(AuditLog).where(AuditLog.entity_type == "maintenance_task")
    ).all()
    assert len(audit_entries) == 3


def test_verifications_risk_calculation_261_fz(db_session: Session) -> None:
    client = TestClient(app)
    ops_h = _headers(db_session, "ops")
    staff_h = _headers(db_session, "staff")

    # ops sees both due_soon (350000) and overdue (141000), not healthy meter
    resp = client.get(
        "/api/v1/tasks/verifications-risk",
        headers=ops_h,
        params={"reference_date": "2026-11-24"},
    )
    assert resp.status_code == 200
    data = resp.json()
    assert data["total_risk_rub_month"] == 8000.0
    assert len(data["items"]) == 2

    first, second = data["items"][0], data["items"][1]
    assert first["postal_code"] == "141000"
    assert first["days_left"] == -5
    assert first["severity"] == "critical"
    assert first["risk_rub_month"] == 6000.0

    assert second["postal_code"] == "350000"
    assert second["days_left"] == 11
    assert second["severity"] == "warning"
    assert second["risk_rub_month"] == 2000.0

    # staff scope sees only their office (141000)
    staff_resp = client.get(
        "/api/v1/tasks/verifications-risk",
        headers=staff_h,
        params={"reference_date": "2026-11-24"},
    )
    assert staff_resp.status_code == 200
    assert staff_resp.json()["total_risk_rub_month"] == 6000.0
    assert len(staff_resp.json()["items"]) == 1
