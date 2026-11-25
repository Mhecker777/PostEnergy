from collections.abc import Generator

from fastapi import Depends, FastAPI, HTTPException
from fastapi.testclient import TestClient
import pytest
from sqlalchemy import create_engine, select
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import StaticPool

from app.core.audit import write_audit_log
from app.core.config import settings
from app.core.security import (
    create_access_token,
    get_current_user,
    hash_password,
    require_roles,
    verify_1c_api_key,
    verify_office_scope,
)
from app.db.base import Base
from app.db.models.geo import Region
from app.db.models.office import PostOffice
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

        office_msk = PostOffice(
            postal_code="101000",
            name="ОПС №101000",
            region_id=msk.id,
            office_type_code="flagship",
            address="г. Москва, ул. Мясницкая, 26",
            lat=55.762,
            lon=37.638,
            area_m2=250.0,
            floors=2,
            work_schedule="Пн-Вс 08:00-22:00",
            monthly_visitors=10000,
            heating_type="central",
        )
        office_ekb = PostOffice(
            postal_code="620014",
            name="ОПС №620014",
            region_id=ekb.id,
            office_type_code="urban",
            address="г. Екатеринбург, ул. Малышева, 15",
            lat=56.835,
            lon=60.601,
            area_m2=120.0,
            floors=1,
            work_schedule="Пн-Сб 08:00-20:00",
            monthly_visitors=4500,
            heating_type="central",
        )
        session.add_all([office_msk, office_ekb])
        session.flush()

        pw_hash = hash_password("demo1234")
        demo_users = [
            User(
                email="staff@post-energy.ru",
                password_hash=pw_hash,
                full_name="Сотрудник ОПС",
                role="staff",
                region_id=msk.id,
                post_office_id=office_msk.id,
                is_demo=True,
            ),
            User(
                email="manager@post-energy.ru",
                password_hash=pw_hash,
                full_name="Руководитель ОПС",
                role="manager",
                region_id=msk.id,
                post_office_id=office_msk.id,
                is_demo=True,
            ),
            User(
                email="ops@post-energy.ru",
                password_hash=pw_hash,
                full_name="Инженер эксплуатации",
                role="ops",
                region_id=None,
                post_office_id=None,
                is_demo=True,
            ),
            User(
                email="regional@post-energy.ru",
                password_hash=pw_hash,
                full_name="Региональный менеджер",
                role="regional",
                region_id=ekb.id,
                post_office_id=None,
                is_demo=True,
            ),
            User(
                email="admin@post-energy.ru",
                password_hash=pw_hash,
                full_name="Администратор",
                role="admin",
                region_id=None,
                post_office_id=None,
                is_demo=True,
            ),
        ]
        session.add_all(demo_users)
        session.commit()

        def _override_get_db() -> Generator[Session, None, None]:
            with TestingSessionLocal() as s:
                yield s

        app.dependency_overrides[get_db] = _override_get_db
        try:
            yield session
        finally:
            app.dependency_overrides.clear()


def test_login_success_and_invalid_password(db_session: Session) -> None:
    client = TestClient(app)

    ok_resp = client.post(
        "/api/v1/auth/login",
        json={"email": "ADMIN@post-energy.ru", "password": "demo1234"},
    )
    assert ok_resp.status_code == 200
    body = ok_resp.json()
    assert body["token_type"] == "bearer"
    assert body["user"]["email"] == "admin@post-energy.ru"
    assert body["user"]["role"] == "admin"

    me_resp = client.get(
        "/api/v1/auth/me",
        headers={"Authorization": f"Bearer {body['access_token']}"},
    )
    assert me_resp.status_code == 200
    assert me_resp.json()["email"] == "admin@post-energy.ru"

    bad_pw_resp = client.post(
        "/api/v1/auth/login",
        json={"email": "admin@post-energy.ru", "password": "wrong-password"},
    )
    assert bad_pw_resp.status_code == 401

    no_auth_me = client.get("/api/v1/auth/me")
    assert no_auth_me.status_code == 401


def test_demo_switch_all_5_roles_writes_audit_log(db_session: Session) -> None:
    client = TestClient(app)
    roles = ["staff", "manager", "ops", "regional", "admin"]

    for role in roles:
        resp = client.post("/api/v1/auth/demo-switch", json={"role": role})
        assert resp.status_code == 200
        data = resp.json()
        assert data["user"]["role"] == role
        assert data["access_token"]

        me_resp = client.get(
            "/api/v1/auth/me",
            headers={"Authorization": f"Bearer {data['access_token']}"},
        )
        assert me_resp.status_code == 200
        assert me_resp.json()["role"] == role

    logs = db_session.scalars(
        select(AuditLog).where(AuditLog.action == "role_switch")
    ).all()
    assert len(logs) == 5
    assert {log.user_role for log in logs} == set(roles)


def test_demo_switch_forbidden_when_demo_mode_disabled(
    db_session: Session, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(settings, "DEMO_MODE", False)
    client = TestClient(app)

    resp = client.post("/api/v1/auth/demo-switch", json={"role": "admin"})
    assert resp.status_code == 403


def test_rbac_office_scope_and_role_dependencies(db_session: Session) -> None:
    office_msk = db_session.scalar(
        select(PostOffice).where(PostOffice.postal_code == "101000")
    )
    office_ekb = db_session.scalar(
        select(PostOffice).where(PostOffice.postal_code == "620014")
    )
    assert office_msk is not None
    assert office_ekb is not None

    staff = db_session.scalar(select(User).where(User.role == "staff"))
    manager = db_session.scalar(select(User).where(User.role == "manager"))
    regional = db_session.scalar(select(User).where(User.role == "regional"))
    ops = db_session.scalar(select(User).where(User.role == "ops"))
    admin = db_session.scalar(select(User).where(User.role == "admin"))
    assert all(u is not None for u in (staff, manager, regional, ops, admin))

    # Direct scope checks
    verify_office_scope(staff, office_msk)
    with pytest.raises(HTTPException) as exc_staff:
        verify_office_scope(staff, office_ekb)
    assert exc_staff.value.status_code == 403

    verify_office_scope(manager, office_msk)
    with pytest.raises(HTTPException) as exc_manager:
        verify_office_scope(manager, office_ekb)
    assert exc_manager.value.status_code == 403

    verify_office_scope(regional, office_ekb)
    with pytest.raises(HTTPException) as exc_regional:
        verify_office_scope(regional, office_msk)
    assert exc_regional.value.status_code == 403

    verify_office_scope(ops, office_msk)
    verify_office_scope(ops, office_ekb)
    verify_office_scope(admin, office_msk)
    verify_office_scope(admin, office_ekb)

    # HTTP route checks for require_roles, verify_office_scope and verify_1c_api_key
    probe_app = FastAPI()
    probe_app.dependency_overrides[get_db] = app.dependency_overrides[get_db]

    @probe_app.get("/probe/admin-only")
    def _admin_only(_: User = Depends(require_roles("admin"))) -> dict[str, str]:
        return {"ok": "admin"}

    @probe_app.get("/probe/offices/{office_id}")
    def _office_scope_route(
        office_id: int,
        current_user: User = Depends(get_current_user),
        db: Session = Depends(get_db),
    ) -> dict[str, int]:
        office = db.get(PostOffice, office_id)
        assert office is not None
        verify_office_scope(current_user, office)
        return {"office_id": office.id}

    @probe_app.get("/probe/1c")
    def _one_c(_: User | str = Depends(verify_1c_api_key)) -> dict[str, str]:
        return {"ok": "1c"}

    probe_client = TestClient(probe_app)
    staff_token = create_access_token(staff.id, staff.role)
    admin_token = create_access_token(admin.id, admin.role)

    # staff denied on admin-only and foreign office
    assert (
        probe_client.get(
            "/probe/admin-only", headers={"Authorization": f"Bearer {staff_token}"}
        ).status_code
        == 403
    )
    assert (
        probe_client.get(
            "/probe/admin-only", headers={"Authorization": f"Bearer {admin_token}"}
        ).status_code
        == 200
    )
    assert (
        probe_client.get(
            f"/probe/offices/{office_ekb.id}",
            headers={"Authorization": f"Bearer {staff_token}"},
        ).status_code
        == 403
    )
    assert (
        probe_client.get(
            f"/probe/offices/{office_msk.id}",
            headers={"Authorization": f"Bearer {staff_token}"},
        ).status_code
        == 200
    )

    # 1C integration auth checks
    assert (
        probe_client.get(
            "/probe/1c", headers={"X-API-Key": settings.API_1C_TOKEN}
        ).status_code
        == 200
    )
    assert (
        probe_client.get("/probe/1c", headers={"X-API-Key": "bad-key"}).status_code
        == 401
    )
    assert (
        probe_client.get(
            "/probe/1c", headers={"Authorization": f"Bearer {admin_token}"}
        ).status_code
        == 200
    )
    assert (
        probe_client.get(
            "/probe/1c", headers={"Authorization": f"Bearer {staff_token}"}
        ).status_code
        == 403
    )


def test_write_audit_log_helper(db_session: Session) -> None:
    admin = db_session.scalar(select(User).where(User.role == "admin"))
    assert admin is not None

    entry = write_audit_log(
        db=db_session,
        user=admin,
        action="update",
        entity_type="post_office",
        entity_id=42,
        old_data={"floors": 1},
        new_data={"floors": 2},
        ip="127.0.0.1",
        commit=True,
    )
    assert entry.id is not None
    assert entry.diff_json == {"old": {"floors": 1}, "new": {"floors": 2}}
    assert entry.ip_address == "127.0.0.1"
