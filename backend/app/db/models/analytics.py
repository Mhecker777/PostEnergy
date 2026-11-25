from datetime import date, datetime
from decimal import Decimal

from sqlalchemy import (
    Boolean,
    Date,
    DateTime,
    Float,
    ForeignKey,
    Index,
    Integer,
    Numeric,
    String,
    Text,
    func,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base, JSONBCompat


class MaintenanceTask(Base):
    """Scheduled or reactive operational task (cleaning, TO, verification, repair)."""

    __tablename__ = "maintenance_tasks"
    __table_args__ = (
        Index(
            "ix_maintenance_tasks_custom_fields_gin",
            "custom_fields",
            postgresql_using="gin",
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    post_office_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("post_offices.id", ondelete="CASCADE"), nullable=False
    )
    meter_id: Mapped[int | None] = mapped_column(
        Integer, ForeignKey("meters.id", ondelete="SET NULL"), nullable=True
    )
    task_type_code: Mapped[str] = mapped_column(String(32), nullable=False)
    title: Mapped[str] = mapped_column(String(255), nullable=False)
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    contractor_name: Mapped[str | None] = mapped_column(String(255), nullable=True)
    status: Mapped[str] = mapped_column(String(32), default="planned", nullable=False)
    due_date: Mapped[date] = mapped_column(Date, nullable=False)
    completed_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    recurrence_rule: Mapped[str | None] = mapped_column(String(64), nullable=True)
    estimated_cost_rub: Mapped[Decimal | None] = mapped_column(
        Numeric(12, 2), nullable=True
    )
    actual_cost_rub: Mapped[Decimal | None] = mapped_column(Numeric(12, 2), nullable=True)
    proof_photo_url: Mapped[str | None] = mapped_column(String(500), nullable=True)
    custom_fields: Mapped[dict[str, object]] = mapped_column(
        JSONBCompat, default=dict, nullable=False
    )
    created_by: Mapped[int | None] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )

    post_office: Mapped["PostOffice"] = relationship(
        "PostOffice", back_populates="maintenance_tasks"
    )
    meter: Mapped["Meter | None"] = relationship("Meter", foreign_keys=[meter_id])
    creator: Mapped["User | None"] = relationship("User", foreign_keys=[created_by])


class Anomaly(Base):
    """Detected resource anomaly or 261-FZ verification risk."""

    __tablename__ = "anomalies"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    post_office_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("post_offices.id", ondelete="CASCADE"), nullable=False
    )
    resource_type: Mapped[str] = mapped_column(String(32), nullable=False)
    period_year: Mapped[int] = mapped_column(Integer, nullable=False)
    period_month: Mapped[int] = mapped_column(Integer, nullable=False)
    anomaly_type: Mapped[str] = mapped_column(String(64), nullable=False)
    severity: Mapped[str] = mapped_column(String(32), nullable=False)
    is_safety_alert: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    actual_value: Mapped[float] = mapped_column(Float, nullable=False)
    baseline_value: Mapped[float] = mapped_column(Float, nullable=False)
    deviation_pct: Mapped[float] = mapped_column(Float, nullable=False)
    overpay_rub_month: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False)
    explanation_text: Mapped[str] = mapped_column(Text, nullable=False)
    norm_ref: Mapped[str] = mapped_column(String(255), nullable=False)
    status: Mapped[str] = mapped_column(String(32), default="open", nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )

    post_office: Mapped["PostOffice"] = relationship(
        "PostOffice", back_populates="anomalies"
    )
    recommendations: Mapped[list["Recommendation"]] = relationship(
        "Recommendation", back_populates="anomaly"
    )


class Recommendation(Base):
    """Actionable energy-saving recommendation with CAPEX and payback estimate."""

    __tablename__ = "recommendations"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    post_office_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("post_offices.id", ondelete="CASCADE"), nullable=False
    )
    anomaly_id: Mapped[int | None] = mapped_column(
        Integer, ForeignKey("anomalies.id", ondelete="SET NULL"), nullable=True
    )
    measure_code: Mapped[str] = mapped_column(String(64), nullable=False)
    title: Mapped[str] = mapped_column(String(255), nullable=False)
    explanation_text: Mapped[str] = mapped_column(Text, nullable=False)
    action_steps_json: Mapped[list[str]] = mapped_column(
        JSONBCompat, default=list, nullable=False
    )
    saving_rub_month: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False)
    saving_rub_year: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False)
    capex_rub: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False)
    payback_months: Mapped[float | None] = mapped_column(Float, nullable=True)
    norm_ref: Mapped[str] = mapped_column(String(255), nullable=False)
    status: Mapped[str] = mapped_column(String(32), default="new", nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )

    post_office: Mapped["PostOffice"] = relationship(
        "PostOffice", back_populates="recommendations"
    )
    anomaly: Mapped["Anomaly | None"] = relationship(
        "Anomaly", back_populates="recommendations"
    )
