from sqlalchemy import create_engine, func, select
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool

from app.db.base import Base
import app.db.models  # noqa: F401
from app.db.models.analytics import Anomaly, MaintenanceTask, Recommendation
from app.db.models.constructor import CustomFieldDefinition, Dictionary
from app.db.models.geo import Region, Tariff, WeatherMonthly
from app.db.models.office import Meter, MeterReading, PostOffice
from app.db.models.user import AuditLog, User
from app.seed import seed


def test_seed_idempotent_and_detects_all_6_demo_cases() -> None:
    engine = create_engine(
        "sqlite+pysqlite:///:memory:",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
        future=True,
    )
    Base.metadata.create_all(bind=engine)

    with Session(engine) as db:
        seed(db)
        # Second call must be strictly idempotent
        seed(db)

        assert db.scalar(select(func.count(Region.id))) == 4
        assert db.scalar(select(func.count(PostOffice.id))) == 30
        assert db.scalar(select(func.count(WeatherMonthly.id))) == 4 * 14
        assert db.scalar(select(func.count(Tariff.id))) == 4 * 4
        assert db.scalar(select(func.count(Dictionary.id))) == 5
        assert db.scalar(select(func.count(CustomFieldDefinition.id))) == 2
        assert db.scalar(select(func.count(MaintenanceTask.id))) == 120
        overdue_count = db.scalar(
            select(func.count(MaintenanceTask.id)).where(
                MaintenanceTask.status == "overdue"
            )
        )
        assert overdue_count is not None and 4 <= overdue_count <= 5
        audit_count = db.scalar(select(func.count(AuditLog.id)))
        assert audit_count is not None and 15 <= audit_count <= 20

        # Check all 5 demo roles
        demo_users = db.scalars(select(User).where(User.is_demo.is_(True))).all()
        assert {u.role for u in demo_users} == {
            "staff",
            "manager",
            "ops",
            "regional",
            "admin",
        }

        # Check EKB Nov 2026 is 4 C colder than Nov 2025
        ekb = db.scalar(select(Region).where(Region.code == "EKB"))
        assert ekb is not None
        w_2025 = db.scalar(
            select(WeatherMonthly).where(
                WeatherMonthly.region_id == ekb.id,
                WeatherMonthly.year == 2025,
                WeatherMonthly.month == 11,
            )
        )
        w_2026 = db.scalar(
            select(WeatherMonthly).where(
                WeatherMonthly.region_id == ekb.id,
                WeatherMonthly.year == 2026,
                WeatherMonthly.month == 11,
            )
        )
        assert w_2025 is not None and w_2026 is not None
        assert w_2025.avg_temp_c - w_2026.avg_temp_c == 4.0

        # Check all 6 demo cases in anomalies & recommendations
        offices_by_code = {
            o.postal_code: o for o in db.scalars(select(PostOffice)).all()
        }
        anomalies = db.scalars(select(Anomaly)).all()
        anomalies_by_office: dict[int, list[Anomaly]] = {}
        for anom in anomalies:
            anomalies_by_office.setdefault(anom.post_office_id, []).append(anom)

        # Case 1: 101000 electric_overuse critical
        case1 = anomalies_by_office[offices_by_code["101000"].id]
        assert any(
            a.anomaly_type == "electric_overuse" and a.severity == "critical"
            for a in case1
        )

        # Case 2: 191025 water_leak critical + is_safety_alert=True
        case2 = anomalies_by_office[offices_by_code["191025"].id]
        assert any(
            a.anomaly_type == "water_leak"
            and a.severity == "critical"
            and a.is_safety_alert is True
            for a in case2
        )

        # Case 3: 620014 heat_overheat_gsop critical
        case3 = anomalies_by_office[offices_by_code["620014"].id]
        assert any(
            a.anomaly_type == "heat_overheat_gsop" and a.severity == "critical"
            for a in case3
        )

        # Case 4: 623700 gas_boiler_degradation
        case4 = anomalies_by_office[offices_by_code["623700"].id]
        assert any(a.anomaly_type == "gas_boiler_degradation" for a in case4)

        # Case 5a: 350000 verification_risk warning
        case5a = anomalies_by_office[offices_by_code["350000"].id]
        assert any(
            a.anomaly_type == "verification_risk" and a.severity == "warning"
            for a in case5a
        )

        # Case 5b: 141000 verification_risk critical + is_safety_alert=True
        case5b = anomalies_by_office[offices_by_code["141000"].id]
        assert any(
            a.anomaly_type == "verification_risk"
            and a.severity == "critical"
            and a.is_safety_alert is True
            for a in case5b
        )

        # Case 6: 125009 green office -> zero anomalies
        assert offices_by_code["125009"].id not in anomalies_by_office

        # Control check: normal EKB office 620075 in -9.5 C cold weather has NO anomaly
        assert offices_by_code["620075"].id not in anomalies_by_office

        # Recommendations created 1-to-1 for detected anomalies
        rec_count = db.scalar(select(func.count(Recommendation.id)))
        assert rec_count == len(anomalies)
        assert rec_count is not None and rec_count >= 6
