import calendar
from datetime import date
import statistics

import httpx
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db.models.geo import Region, WeatherMonthly
from app.services.analytics_engine import calc_hdd_gsop


OPEN_METEO_URL = "https://api.open-meteo.com/v1/forecast"


def upsert_weather_month(
    db: Session,
    *,
    region_id: int,
    year: int,
    month: int,
    avg_temp_c: float,
    days_in_month: int,
    source: str,
) -> WeatherMonthly:
    """Create or update monthly weather and recalculate HDD/GSOP."""
    hdd_gsop = calc_hdd_gsop(avg_temp_c, days_in_month)
    existing = db.scalar(
        select(WeatherMonthly).where(
            WeatherMonthly.region_id == region_id,
            WeatherMonthly.year == year,
            WeatherMonthly.month == month,
        )
    )
    if existing is not None:
        existing.avg_temp_c = avg_temp_c
        existing.days_in_month = days_in_month
        existing.hdd_gsop = hdd_gsop
        existing.source = source
        db.flush()
        return existing

    entry = WeatherMonthly(
        region_id=region_id,
        year=year,
        month=month,
        avg_temp_c=avg_temp_c,
        days_in_month=days_in_month,
        hdd_gsop=hdd_gsop,
        source=source,
    )
    db.add(entry)
    db.flush()
    return entry


def sync_open_meteo_current(
    db: Session,
    *,
    year: int | None = None,
    month: int | None = None,
) -> dict[str, int | str]:
    """Optionally sync current month temperature from Open-Meteo with safe fallback."""
    today = date.today()
    target_year = year or today.year
    target_month = month or today.month
    days_in_month = calendar.monthrange(target_year, target_month)[1]

    regions = db.scalars(select(Region).order_by(Region.id.asc())).all()
    synced = 0
    fallback = 0

    for region in regions:
        try:
            with httpx.Client(timeout=6.0) as client:
                resp = client.get(
                    OPEN_METEO_URL,
                    params={
                        "latitude": region.center_lat,
                        "longitude": region.center_lon,
                        "daily": "temperature_2m_mean",
                        "past_days": 7,
                        "forecast_days": 1,
                        "timezone": "Europe/Moscow",
                    },
                )
                resp.raise_for_status()
                temps = resp.json().get("daily", {}).get("temperature_2m_mean", [])
                numeric_temps = [float(t) for t in temps if t is not None]
                if not numeric_temps:
                    raise ValueError("Empty temperature series")
                avg_temp = round(statistics.mean(numeric_temps), 1)
                upsert_weather_month(
                    db,
                    region_id=region.id,
                    year=target_year,
                    month=target_month,
                    avg_temp_c=avg_temp,
                    days_in_month=days_in_month,
                    source="open_meteo",
                )
                synced += 1
        except Exception:
            fallback += 1

    db.commit()
    return {
        "year": target_year,
        "month": target_month,
        "synced_regions": synced,
        "fallback_regions": fallback,
        "mode": "open_meteo" if synced > 0 else "fallback",
    }
