from decimal import Decimal

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.core.audit import write_audit_log
from app.core.security import require_roles
from app.db.models.geo import Region, Tariff, WeatherMonthly
from app.db.models.office import PostOffice
from app.db.models.user import AuditLog, User
from app.db.session import get_db
from app.schemas.admin import (
    AuditLogOut,
    TariffCreate,
    TariffOut,
    WeatherOut,
    WeatherSyncResponse,
    WeatherUpsert,
)
from app.services.weather_service import sync_open_meteo_current, upsert_weather_month

router = APIRouter()


@router.get("/tariffs", response_model=list[TariffOut], summary="Список региональных тарифов")
def list_tariffs(
    region_id: int | None = None,
    _: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
) -> list[TariffOut]:
    """List utility tariffs across regions (admin only)."""
    stmt = select(Tariff).order_by(
        Tariff.region_id.asc(), Tariff.resource_type.asc(), Tariff.effective_from.desc()
    )
    if region_id is not None:
        stmt = stmt.where(Tariff.region_id == region_id)
    tariffs = db.scalars(stmt).all()
    regions = {r.id: r for r in db.scalars(select(Region)).all()}

    return [
        TariffOut(
            id=t.id,
            region_id=t.region_id,
            region_code=regions[t.region_id].code if t.region_id in regions else None,
            region_name=regions[t.region_id].name if t.region_id in regions else None,
            resource_type=t.resource_type,
            unit=t.unit,
            rate_rub=round(float(t.rate_rub), 2),
            effective_from=t.effective_from,
            effective_to=t.effective_to,
        )
        for t in tariffs
    ]


@router.post(
    "/tariffs",
    response_model=TariffOut,
    status_code=status.HTTP_201_CREATED,
    summary="Добавить региональный тариф",
)
def create_tariff(
    payload: TariffCreate,
    request: Request,
    current_user: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
) -> TariffOut:
    """Create a regional utility tariff and log the change to audit_logs (admin only)."""
    region = db.get(Region, payload.region_id)
    if region is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Регион не найден",
        )

    tariff = Tariff(
        region_id=payload.region_id,
        resource_type=payload.resource_type,
        unit=payload.unit.strip(),
        rate_rub=Decimal(str(round(payload.rate_rub, 2))),
        effective_from=payload.effective_from,
        effective_to=payload.effective_to,
    )
    db.add(tariff)
    db.flush()

    write_audit_log(
        db=db,
        user=current_user,
        action="create",
        entity_type="tariff",
        entity_id=tariff.id,
        old_data=None,
        new_data={
            "region_id": tariff.region_id,
            "resource_type": tariff.resource_type,
            "rate_rub": float(tariff.rate_rub),
        },
        ip=request.client.host if request.client else None,
    )
    db.commit()
    db.refresh(tariff)

    return TariffOut(
        id=tariff.id,
        region_id=tariff.region_id,
        region_code=region.code,
        region_name=region.name,
        resource_type=tariff.resource_type,
        unit=tariff.unit,
        rate_rub=round(float(tariff.rate_rub), 2),
        effective_from=tariff.effective_from,
        effective_to=tariff.effective_to,
    )


@router.get("/weather", response_model=list[WeatherOut], summary="Помесячная погода и ГСОП")
def list_weather(
    region_id: int | None = None,
    _: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
) -> list[WeatherOut]:
    """List monthly weather and HDD/GSOP records (admin only)."""
    stmt = select(WeatherMonthly).order_by(
        WeatherMonthly.year.desc(),
        WeatherMonthly.month.desc(),
        WeatherMonthly.region_id.asc(),
    )
    if region_id is not None:
        stmt = stmt.where(WeatherMonthly.region_id == region_id)
    records = db.scalars(stmt).all()
    regions = {r.id: r for r in db.scalars(select(Region)).all()}

    return [
        WeatherOut(
            id=w.id,
            region_id=w.region_id,
            region_code=regions[w.region_id].code if w.region_id in regions else None,
            region_name=regions[w.region_id].name if w.region_id in regions else None,
            year=w.year,
            month=w.month,
            avg_temp_c=w.avg_temp_c,
            days_in_month=w.days_in_month,
            hdd_gsop=w.hdd_gsop,
            source=w.source,
        )
        for w in records
    ]


@router.post(
    "/weather",
    response_model=WeatherOut,
    status_code=status.HTTP_201_CREATED,
    summary="Добавить или обновить погоду месяца с пересчётом ГСОП",
)
def upsert_weather(
    payload: WeatherUpsert,
    request: Request,
    current_user: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
) -> WeatherOut:
    """Create or update monthly weather and recalculate HDD/GSOP (admin only)."""
    region = db.get(Region, payload.region_id)
    if region is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Регион не найден",
        )

    entry = upsert_weather_month(
        db,
        region_id=payload.region_id,
        year=payload.year,
        month=payload.month,
        avg_temp_c=payload.avg_temp_c,
        days_in_month=payload.days_in_month,
        source=payload.source,
    )
    write_audit_log(
        db=db,
        user=current_user,
        action="update",
        entity_type="weather_monthly",
        entity_id=entry.id,
        old_data=None,
        new_data={
            "region_id": entry.region_id,
            "period": f"{entry.year}-{entry.month:02d}",
            "avg_temp_c": entry.avg_temp_c,
            "hdd_gsop": entry.hdd_gsop,
        },
        ip=request.client.host if request.client else None,
    )
    db.commit()
    db.refresh(entry)

    return WeatherOut(
        id=entry.id,
        region_id=entry.region_id,
        region_code=region.code,
        region_name=region.name,
        year=entry.year,
        month=entry.month,
        avg_temp_c=entry.avg_temp_c,
        days_in_month=entry.days_in_month,
        hdd_gsop=entry.hdd_gsop,
        source=entry.source,
    )


@router.post(
    "/weather/sync-open-meteo",
    response_model=WeatherSyncResponse,
    summary="Синхронизация текущей погоды из Open-Meteo",
)
def sync_weather_open_meteo(
    request: Request,
    year: int | None = None,
    month: int | None = None,
    current_user: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
) -> WeatherSyncResponse:
    """Sync current monthly temperatures from Open-Meteo API with safe fallback."""
    result = sync_open_meteo_current(db, year=year, month=month)
    write_audit_log(
        db=db,
        user=current_user,
        action="update",
        entity_type="weather_monthly",
        entity_id=None,
        old_data=None,
        new_data=dict(result),
        ip=request.client.host if request.client else None,
        commit=True,
    )
    return WeatherSyncResponse(
        year=int(result["year"]),
        month=int(result["month"]),
        synced_regions=int(result["synced_regions"]),
        fallback_regions=int(result["fallback_regions"]),
        mode=str(result["mode"]),  # type: ignore[arg-type]
    )


@router.get(
    "/audit-logs",
    response_model=list[AuditLogOut],
    summary="Журнал аудита безопасности (append-only)",
)
def list_audit_logs(
    entity_type: str | None = None,
    user_role: str | None = None,
    limit: int = Query(default=100, ge=1, le=500),
    current_user: User = Depends(require_roles("admin", "regional", "ops")),
    db: Session = Depends(get_db),
) -> list[AuditLogOut]:
    """Read immutable audit_logs entries (admin, ops, and scoped regional)."""
    stmt = select(AuditLog).order_by(AuditLog.created_at.desc(), AuditLog.id.desc())

    if current_user.role == "regional":
        if current_user.region_id is None:
            return []
        region_user_ids = select(User.id).where(User.region_id == current_user.region_id)
        region_office_ids = select(PostOffice.id).where(
            PostOffice.region_id == current_user.region_id
        )
        stmt = stmt.where(
            or_(
                AuditLog.user_id.in_(region_user_ids),
                (
                    (AuditLog.entity_type == "post_office")
                    & (AuditLog.entity_id.in_(region_office_ids))
                ),
            )
        )

    if entity_type:
        stmt = stmt.where(AuditLog.entity_type == entity_type)
    if user_role:
        stmt = stmt.where(AuditLog.user_role == user_role)

    rows = db.scalars(stmt.limit(limit)).all()
    return [AuditLogOut.model_validate(row) for row in rows]
