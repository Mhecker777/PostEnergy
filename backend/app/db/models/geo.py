from datetime import date
from decimal import Decimal

from sqlalchemy import Date, Float, ForeignKey, Integer, Numeric, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base


class Region(Base):
    """Geographic region of postal offices network."""

    __tablename__ = "regions"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    code: Mapped[str] = mapped_column(String(16), unique=True, nullable=False, index=True)
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    center_lat: Mapped[float] = mapped_column(Float, nullable=False)
    center_lon: Mapped[float] = mapped_column(Float, nullable=False)
    default_zoom: Mapped[int] = mapped_column(Integer, default=10, nullable=False)

    weather_records: Mapped[list["WeatherMonthly"]] = relationship(
        "WeatherMonthly", back_populates="region", cascade="all, delete-orphan"
    )
    tariffs: Mapped[list["Tariff"]] = relationship(
        "Tariff", back_populates="region", cascade="all, delete-orphan"
    )
    post_offices: Mapped[list["PostOffice"]] = relationship(
        "PostOffice", back_populates="region"
    )


class WeatherMonthly(Base):
    """Monthly weather and heating degree days (HDD/GSOP) by region."""

    __tablename__ = "weather_monthly"
    __table_args__ = (
        UniqueConstraint(
            "region_id",
            "year",
            "month",
            name="uq_weather_monthly_region_year_month",
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    region_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("regions.id", ondelete="CASCADE"), nullable=False
    )
    year: Mapped[int] = mapped_column(Integer, nullable=False)
    month: Mapped[int] = mapped_column(Integer, nullable=False)
    avg_temp_c: Mapped[float] = mapped_column(Float, nullable=False)
    days_in_month: Mapped[int] = mapped_column(Integer, nullable=False)
    hdd_gsop: Mapped[float] = mapped_column(Float, nullable=False)
    source: Mapped[str] = mapped_column(String(32), default="seed", nullable=False)

    region: Mapped["Region"] = relationship("Region", back_populates="weather_records")


class Tariff(Base):
    """Regional utility tariff rates per resource type and effective period."""

    __tablename__ = "tariffs"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    region_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("regions.id", ondelete="CASCADE"), nullable=False
    )
    resource_type: Mapped[str] = mapped_column(String(32), nullable=False)
    unit: Mapped[str] = mapped_column(String(32), nullable=False)
    rate_rub: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False)
    effective_from: Mapped[date] = mapped_column(Date, nullable=False)
    effective_to: Mapped[date | None] = mapped_column(Date, nullable=True)

    region: Mapped["Region"] = relationship("Region", back_populates="tariffs")
