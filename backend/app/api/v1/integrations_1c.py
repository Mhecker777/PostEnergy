from decimal import Decimal

from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.audit import write_audit_log
from app.core.security import verify_1c_api_key
from app.db.models.geo import Region
from app.db.models.office import Meter, MeterReading, PostOffice
from app.db.models.user import User
from app.db.session import get_db
from app.schemas.admin import (
    OneCAccrualItem,
    OneCAccrualsResponse,
    OneCReadingsBatchRequest,
    OneCReadingsBatchResponse,
)
from app.services.analytics_engine import recalculate_office
from app.services.office_summary import resolve_reporting_period
from app.services.readings_service import PossibleTypoError, evaluate_reading_values

router = APIRouter()


@router.get(
    "/accruals",
    response_model=OneCAccrualsResponse,
    summary="Реестр начислений для 1С (по X-API-Key или JWT admin/regional)",
)
def get_1c_accruals(
    year: int | None = None,
    month: int | None = None,
    actor: User | str = Depends(verify_1c_api_key),
    db: Session = Depends(get_db),
) -> OneCAccrualsResponse:
    """Return aggregated utility accruals per post office and resource for 1C."""
    target_year, target_month = resolve_reporting_period(db, year, month)

    office_stmt = select(PostOffice).order_by(PostOffice.postal_code.asc())
    if isinstance(actor, User) and actor.role == "regional":
        if actor.region_id is None:
            return OneCAccrualsResponse(
                period=f"{target_year}-{target_month:02d}",
                total_amount_rub=0.0,
                items=[],
            )
        office_stmt = office_stmt.where(PostOffice.region_id == actor.region_id)

    offices = db.scalars(office_stmt).all()
    if not offices:
        return OneCAccrualsResponse(
            period=f"{target_year}-{target_month:02d}",
            total_amount_rub=0.0,
            items=[],
        )

    offices_by_id = {o.id: o for o in offices}
    regions_by_id = {r.id: r for r in db.scalars(select(Region)).all()}
    meters_by_id = {
        m.id: m
        for m in db.scalars(
            select(Meter).where(Meter.post_office_id.in_(list(offices_by_id.keys())))
        ).all()
    }
    readings = db.scalars(
        select(MeterReading).where(
            MeterReading.post_office_id.in_(list(offices_by_id.keys())),
            MeterReading.period_year == target_year,
            MeterReading.period_month == target_month,
        )
    ).all()

    grouped: dict[tuple[int, str], dict[str, object]] = {}
    for r in readings:
        meter = meters_by_id.get(r.meter_id)
        if meter is None:
            continue
        key = (r.post_office_id, meter.resource_type)
        bucket = grouped.setdefault(
            key,
            {
                "unit": meter.unit,
                "consumption": 0.0,
                "amount_rub": 0.0,
                "meter_ids": set(),
            },
        )
        bucket["consumption"] = float(bucket["consumption"]) + float(r.consumption)
        bucket["amount_rub"] = float(bucket["amount_rub"]) + float(r.cost_rub)
        meter_set = bucket["meter_ids"]
        assert isinstance(meter_set, set)
        meter_set.add(meter.id)

    items: list[OneCAccrualItem] = []
    total_amount = 0.0
    for (oid, res_type), bucket in sorted(
        grouped.items(),
        key=lambda kv: (offices_by_id[kv[0][0]].postal_code, kv[0][1]),
    ):
        office = offices_by_id[oid]
        region = regions_by_id.get(office.region_id)
        amount = round(float(bucket["amount_rub"]), 2)
        total_amount += amount
        meter_set = bucket["meter_ids"]
        assert isinstance(meter_set, set)
        items.append(
            OneCAccrualItem(
                postal_code=office.postal_code,
                post_office_name=office.name,
                region_code=region.code if region else "",
                resource_type=res_type,
                unit=str(bucket["unit"]),
                consumption=round(float(bucket["consumption"]), 3),
                amount_rub=amount,
                meters_count=len(meter_set),
            )
        )

    return OneCAccrualsResponse(
        period=f"{target_year}-{target_month:02d}",
        total_amount_rub=round(total_amount, 2),
        items=items,
    )


@router.post(
    "/readings",
    response_model=OneCReadingsBatchResponse,
    summary="Пакетный приём показаний из 1С",
)
def ingest_1c_readings(
    payload: OneCReadingsBatchRequest,
    request: Request,
    actor: User | str = Depends(verify_1c_api_key),
    db: Session = Depends(get_db),
) -> OneCReadingsBatchResponse:
    """Ingest utility readings from 1C integration via X-API-Key or admin JWT."""
    if isinstance(actor, User) and actor.role != "admin":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Загрузка показаний из 1С доступна только по X-API-Key или JWT admin",
        )

    accepted = 0
    errors: list[dict[str, object]] = []
    affected_periods: set[tuple[int, int, int]] = set()

    for idx, item in enumerate(payload.readings):
        office = db.scalar(
            select(PostOffice).where(PostOffice.postal_code == item.postal_code.strip())
        )
        if office is None:
            errors.append(
                {"index": idx, "postal_code": item.postal_code, "error": "ОПС не найдено"}
            )
            continue

        meter = db.scalar(
            select(Meter).where(
                Meter.post_office_id == office.id,
                Meter.resource_type == item.resource_type,
                Meter.is_active.is_(True),
            )
        )
        if meter is None:
            errors.append(
                {
                    "index": idx,
                    "postal_code": item.postal_code,
                    "error": f"Нет активного счётчика ({item.resource_type})",
                }
            )
            continue

        try:
            consumption_dec, cost_dec, validation_status = evaluate_reading_values(
                db,
                meter,
                office,
                period_year=item.period_year,
                period_month=item.period_month,
                value_cumulative=item.value_cumulative,
                is_counter_reset=item.is_counter_reset,
                confirm_anomaly=item.confirm_anomaly,
                validation_note=item.validation_note,
            )
        except PossibleTypoError as typo:
            errors.append(
                {
                    "index": idx,
                    "postal_code": item.postal_code,
                    "code": "POSSIBLE_TYPO",
                    "error": typo.message,
                }
            )
            continue
        except HTTPException as exc:
            errors.append(
                {"index": idx, "postal_code": item.postal_code, "error": str(exc.detail)}
            )
            continue

        reading = MeterReading(
            meter_id=meter.id,
            post_office_id=office.id,
            period_year=item.period_year,
            period_month=item.period_month,
            reading_date=item.reading_date,
            value_cumulative=Decimal(str(round(item.value_cumulative, 3))),
            consumption=consumption_dec,
            cost_rub=cost_dec,
            is_counter_reset=item.is_counter_reset,
            validation_status=validation_status,
            validation_note=item.validation_note,
            source="csv",
            created_by=actor.id if isinstance(actor, User) else None,
        )
        db.add(reading)
        accepted += 1
        affected_periods.add((office.id, item.period_year, item.period_month))

    db.flush()
    for oid, y, m in sorted(affected_periods):
        recalculate_office(db, oid, year=y, month=m, commit=False)

    write_audit_log(
        db=db,
        user=actor if isinstance(actor, User) else None,
        user_role=actor.role if isinstance(actor, User) else "1c_integration",
        action="import",
        entity_type="meter_reading",
        entity_id=None,
        old_data=None,
        new_data={"source": "1c", "accepted_count": accepted, "errors_count": len(errors)},
        ip=request.client.host if request.client else None,
    )
    db.commit()
    return OneCReadingsBatchResponse(accepted_count=accepted, errors=errors)
