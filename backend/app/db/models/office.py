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
    UniqueConstraint,
    func,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base, JSONBCompat


class PostOffice(Base):
    """Postal office branch entity with geo coordinates and dynamic custom fields."""

    __tablename__ = "post_offices"
    __table_args__ = (
        Index(
            "ix_post_offices_custom_fields_gin",
            "custom_fields",
            postgresql_using="gin",
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    postal_code: Mapped[str] = mapped_column(
        String(16), unique=True, nullable=False, index=True
    )
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    region_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("regions.id", ondelete="RESTRICT"), nullable=False
    )
    office_type_code: Mapped[str] = mapped_column(String(32), nullable=False)
    address: Mapped[str] = mapped_column(String(500), nullable=False)
    lat: Mapped[float] = mapped_column(Float, nullable=False)
    lon: Mapped[float] = mapped_column(Float, nullable=False)
    area_m2: Mapped[float] = mapped_column(Float, nullable=False)
    floors: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    work_schedule: Mapped[str] = mapped_column(String(255), nullable=False)
    monthly_visitors: Mapped[int] = mapped_column(Integer, nullable=False)
    heating_type: Mapped[str] = mapped_column(String(32), nullable=False)
    manager_name: Mapped[str | None] = mapped_column(String(255), nullable=True)
    engineer_name: Mapped[str | None] = mapped_column(String(255), nullable=True)
    photos_json: Mapped[list[str]] = mapped_column(
        JSONBCompat, default=list, nullable=False
    )
    custom_fields: Mapped[dict[str, object]] = mapped_column(
        JSONBCompat, default=dict, nullable=False
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )

    region: Mapped["Region"] = relationship("Region", back_populates="post_offices")
    equipment_items: Mapped[list["Equipment"]] = relationship(
        "Equipment", back_populates="post_office", cascade="all, delete-orphan"
    )
    meters: Mapped[list["Meter"]] = relationship(
        "Meter", back_populates="post_office", cascade="all, delete-orphan"
    )
    readings: Mapped[list["MeterReading"]] = relationship(
        "MeterReading", back_populates="post_office", cascade="all, delete-orphan"
    )
    maintenance_tasks: Mapped[list["MaintenanceTask"]] = relationship(
        "MaintenanceTask", back_populates="post_office", cascade="all, delete-orphan"
    )
    anomalies: Mapped[list["Anomaly"]] = relationship(
        "Anomaly", back_populates="post_office", cascade="all, delete-orphan"
    )
    recommendations: Mapped[list["Recommendation"]] = relationship(
        "Recommendation", back_populates="post_office", cascade="all, delete-orphan"
    )


class Equipment(Base):
    """Engineering equipment installed at a postal office."""

    __tablename__ = "equipment"
    __table_args__ = (
        Index(
            "ix_equipment_custom_fields_gin",
            "custom_fields",
            postgresql_using="gin",
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    post_office_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("post_offices.id", ondelete="CASCADE"), nullable=False
    )
    equipment_type_code: Mapped[str] = mapped_column(String(64), nullable=False)
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    power_kw: Mapped[float | None] = mapped_column(Float, nullable=True)
    install_year: Mapped[int | None] = mapped_column(Integer, nullable=True)
    status: Mapped[str] = mapped_column(String(32), default="active", nullable=False)
    custom_fields: Mapped[dict[str, object]] = mapped_column(
        JSONBCompat, default=dict, nullable=False
    )

    post_office: Mapped["PostOffice"] = relationship(
        "PostOffice", back_populates="equipment_items"
    )


class Meter(Base):
    """Utility meter installed at a postal office with verification schedule."""

    __tablename__ = "meters"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    post_office_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("post_offices.id", ondelete="CASCADE"), nullable=False
    )
    resource_type: Mapped[str] = mapped_column(String(32), nullable=False)
    serial_number: Mapped[str] = mapped_column(String(128), nullable=False)
    unit: Mapped[str] = mapped_column(String(32), nullable=False)
    installed_at: Mapped[date] = mapped_column(Date, nullable=False)
    verification_interval_months: Mapped[int] = mapped_column(Integer, nullable=False)
    next_verification_date: Mapped[date] = mapped_column(Date, nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)

    post_office: Mapped["PostOffice"] = relationship(
        "PostOffice", back_populates="meters"
    )
    readings: Mapped[list["MeterReading"]] = relationship(
        "MeterReading", back_populates="meter", cascade="all, delete-orphan"
    )


class MeterReading(Base):
    """Monthly cumulative utility reading with calculated consumption and cost."""

    __tablename__ = "meter_readings"
    __table_args__ = (
        UniqueConstraint(
            "meter_id",
            "period_year",
            "period_month",
            name="uq_meter_readings_meter_period",
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    meter_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("meters.id", ondelete="CASCADE"), nullable=False
    )
    post_office_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("post_offices.id", ondelete="CASCADE"), nullable=False
    )
    period_year: Mapped[int] = mapped_column(Integer, nullable=False)
    period_month: Mapped[int] = mapped_column(Integer, nullable=False)
    reading_date: Mapped[date] = mapped_column(Date, nullable=False)
    value_cumulative: Mapped[Decimal] = mapped_column(Numeric(14, 3), nullable=False)
    consumption: Mapped[Decimal] = mapped_column(Numeric(14, 3), nullable=False)
    cost_rub: Mapped[Decimal] = mapped_column(Numeric(14, 2), nullable=False)
    is_counter_reset: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    validation_status: Mapped[str] = mapped_column(
        String(32), default="ok", nullable=False
    )
    validation_note: Mapped[str | None] = mapped_column(Text, nullable=True)
    source: Mapped[str] = mapped_column(String(32), default="manual", nullable=False)
    created_by: Mapped[int | None] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )

    meter: Mapped["Meter"] = relationship("Meter", back_populates="readings")
    post_office: Mapped["PostOffice"] = relationship(
        "PostOffice", back_populates="readings"
    )
    creator: Mapped["User | None"] = relationship("User", foreign_keys=[created_by])
