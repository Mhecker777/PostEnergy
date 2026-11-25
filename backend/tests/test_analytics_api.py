from collections.abc import Generator

from fastapi.testclient import TestClient
import pytest
from sqlalchemy import create_engine, select
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import StaticPool

from app.core.security import create_access_token
from app.db.base import Base
from app.db.models.office import PostOffice
from app.db.models.user import AuditLog, User
from app.db.session import get_db
from app.main import app
from app.seed import seed


@pytest.fixture()
def seeded_db() -> Generator[Session, None, None]:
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
        seed(session)

        def _override_get_db() -> Generator[Session, None, None]:
            with TestingSessionLocal() as s:
                yield s

        app.dependency_overrides[get_db] = _override_get_db
        try:
            yield session
        finally:
            app.dependency_overrides.clear()


def _auth(db: Session, role: str) -> dict[str, str]:
    user = db.scalar(select(User).where(User.role == role))
    assert user is not None
    return {"Authorization": f"Bearer {create_access_token(user.id, user.role)}"}


def test_network_and_office_analytics_and_compare(seeded_db: Session) -> None:
    client = TestClient(app)
    admin_h = _auth(seeded_db, "admin")
    staff_h = _auth(seeded_db, "staff")

    # staff cannot call /network -> 403
    assert client.get("/api/v1/analytics/network", headers=staff_h).status_code == 403

    net_raw = client.get("/api/v1/analytics/network", headers=admin_h)
    assert net_raw.status_code == 200
    net_data = net_raw.json()
    assert net_data["kpis"]["fz261_target_pct"] == -3.0
    assert net_data["kpis"]["open_anomalies"] >= 6
    assert net_data["kpis"]["safety_alerts"] >= 2
    assert len(net_data["monthly_series"]) == 14
    assert len(net_data["resource_breakdown"]) == 4
    assert len(net_data["region_breakdown"]) == 4
    assert len(net_data["top_problem_offices"]) == 5
    assert len(net_data["top_green_offices"]) == 5

    # normalize_gsop=true adjusts heating series
    net_gsop = client.get(
        "/api/v1/analytics/network",
        headers=admin_h,
        params={"normalize_gsop": "true"},
    )
    assert net_gsop.status_code == 200
    assert len(net_gsop.json()["monthly_series"]) == 14

    # Office detail: 620014 has heat_overheat_gsop, 620075 has normal GSOP verdict
    o_620014 = seeded_db.scalar(
        select(PostOffice).where(PostOffice.postal_code == "620014")
    )
    o_620075 = seeded_db.scalar(
        select(PostOffice).where(PostOffice.postal_code == "620075")
    )
    assert o_620014 is not None and o_620075 is not None

    d_620014 = client.get(
        f"/api/v1/analytics/office/{o_620014.id}", headers=admin_h
    )
    assert d_620014.status_code == 200
    body_620014 = d_620014.json()
    assert "перетоп" in body_620014["gsop_verdict_text"].lower()
    assert any(
        a["anomaly_type"] == "heat_overheat_gsop" for a in body_620014["anomalies"]
    )
    assert len(body_620014["recommendations"]) >= 1

    d_620075 = client.get(
        f"/api/v1/analytics/office/{o_620075.id}", headers=admin_h
    )
    assert d_620075.status_code == 200
    assert "перетопа нет" in d_620075.json()["gsop_verdict_text"].lower()

    # staff denied on foreign office -> 403
    assert (
        client.get(
            f"/api/v1/analytics/office/{o_620014.id}", headers=staff_h
        ).status_code
        == 403
    )

    # compare table returns all 30 offices
    cmp_resp = client.get("/api/v1/analytics/compare", headers=admin_h)
    assert cmp_resp.status_code == 200
    assert len(cmp_resp.json()) == 30


def test_what_if_simulator_non_overlapping_invariant(seeded_db: Session) -> None:
    client = TestClient(app)
    admin_h = _auth(seeded_db, "admin")

    # Even with ALL 5 measures at 100%, total saving_pct must stay strictly < 100%
    max_resp = client.post(
        "/api/v1/analytics/what-if",
        headers=admin_h,
        json={
            "scope": "network",
            "measures": {
                "led_upgrade": 100,
                "night_heating": 100,
                "fix_leaks": 100,
                "motion_sensors": 100,
                "pc_signage_schedule": 100,
            },
        },
    )
    assert max_resp.status_code == 200
    data = max_resp.json()
    assert data["baseline_cost_year_rub"] > 0
    assert 0.0 < data["saving_pct"] < 100.0
    assert data["projected_cost_year_rub"] > 0
    assert data["fz261_achieved"] is True
    assert data["capex_rub"] > 0
    assert data["payback_months"] is not None and data["payback_months"] > 0
    for res in data["by_resource"]:
        assert res["saving_pct"] < 100.0

    # Zero measures -> 0 savings and fz261_achieved=False
    zero_resp = client.post(
        "/api/v1/analytics/what-if",
        headers=admin_h,
        json={
            "scope": "network",
            "measures": {
                "led_upgrade": 0,
                "night_heating": 0,
                "fix_leaks": 0,
                "motion_sensors": 0,
                "pc_signage_schedule": 0,
            },
        },
    )
    assert zero_resp.status_code == 200
    assert zero_resp.json()["saving_year_rub"] == 0.0
    assert zero_resp.json()["fz261_achieved"] is False


def test_hr_rating_125009_at_top(seeded_db: Session) -> None:
    client = TestClient(app)
    admin_h = _auth(seeded_db, "admin")

    resp = client.get("/api/v1/analytics/hr-rating", headers=admin_h)
    assert resp.status_code == 200
    data = resp.json()
    assert data["saved_staff_hours_month"] == 48.0
    ranking = data["ranking"]
    assert len(ranking) == 30

    # Office 125009 (Green Office #1) must be in top-3 (#1)
    top_codes = [item["postal_code"] for item in ranking[:3]]
    assert "125009" in top_codes
    assert ranking[0]["postal_code"] == "125009"
    assert ranking[0]["rank"] == 1
    assert ranking[0]["sla_score"] == 100.0


def test_anomaly_and_recommendation_status_patch_writes_audit(
    seeded_db: Session,
) -> None:
    client = TestClient(app)
    ops_h = _auth(seeded_db, "ops")

    anoms = client.get(
        "/api/v1/analytics/anomalies",
        headers=ops_h,
        params={"is_safety_alert": "true"},
    )
    assert anoms.status_code == 200
    anom_list = anoms.json()
    assert len(anom_list) >= 2
    target_anom_id = anom_list[0]["id"]

    patch_anom = client.patch(
        f"/api/v1/analytics/anomalies/{target_anom_id}",
        headers=ops_h,
        json={"status": "acknowledged"},
    )
    assert patch_anom.status_code == 200
    assert patch_anom.json()["status"] == "acknowledged"

    recs = client.get("/api/v1/analytics/recommendations", headers=ops_h)
    assert recs.status_code == 200
    rec_list = recs.json()
    assert len(rec_list) >= 6
    target_rec_id = rec_list[0]["id"]

    patch_rec = client.patch(
        f"/api/v1/analytics/recommendations/{target_rec_id}",
        headers=ops_h,
        json={"status": "in_progress"},
    )
    assert patch_rec.status_code == 200
    assert patch_rec.json()["status"] == "in_progress"

    anom_audit = seeded_db.scalars(
        select(AuditLog).where(
            AuditLog.entity_type == "anomaly",
            AuditLog.entity_id == target_anom_id,
        )
    ).all()
    rec_audit = seeded_db.scalars(
        select(AuditLog).where(
            AuditLog.entity_type == "recommendation",
            AuditLog.entity_id == target_rec_id,
        )
    ).all()
    assert len(anom_audit) == 1
    assert anom_audit[0].diff_json["new"] == {"status": "acknowledged"}
    assert len(rec_audit) == 1
    assert rec_audit[0].diff_json["new"] == {"status": "in_progress"}
