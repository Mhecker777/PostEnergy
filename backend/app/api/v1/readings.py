import io

from fastapi import (
    APIRouter,
    Depends,
    File,
    HTTPException,
    Query,
    Request,
    UploadFile,
    status,
)
from fastapi.responses import JSONResponse, StreamingResponse
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.audit import write_audit_log
from app.core.security import get_current_user, require_roles, verify_office_scope
from app.db.models.office import Meter, MeterReading, PostOffice
from app.db.models.user import User
from app.db.session import get_db
from app.schemas.readings import (
    ImportCommitRequest,
    ImportCommitResponse,
    ImportPreviewResponse,
    MeterCreate,
    MeterOut,
    ReadingCreate,
    ReadingCreateResponse,
    ReadingListResponse,
    RecalculatedAnomalyOut,
)
from app.services.readings_service import (
    MAX_IMPORT_FILE_BYTES,
    PossibleTypoError,
    apply_reading_office_scope,
    build_import_template_bytes,
    build_meter_out,
    build_reading_out,
    commit_readings_import,
    create_single_reading,
    preview_readings_import,
)

office_meters_router = APIRouter()
readings_router = APIRouter()


@office_meters_router.get(
    "/{office_id}/meters",
    response_model=list[MeterOut],
    summary="Список счётчиков отделения",
)
def list_office_meters(
    office_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[MeterOut]:
    """List meters for a post office with last reading and verification status."""
    office = db.get(PostOffice, office_id)
    if office is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Отделение не найдено",
        )
    verify_office_scope(current_user, office)

    meters = db.scalars(
        select(Meter)
        .where(Meter.post_office_id == office_id)
        .order_by(Meter.id.asc())
    ).all()
    return [build_meter_out(db, meter) for meter in meters]


@office_meters_router.post(
    "/{office_id}/meters",
    response_model=MeterOut,
    status_code=status.HTTP_201_CREATED,
    summary="Добавить прибор учёта в отделение",
)
def create_office_meter(
    office_id: int,
    payload: MeterCreate,
    request: Request,
    current_user: User = Depends(require_roles("ops", "regional", "admin")),
    db: Session = Depends(get_db),
) -> MeterOut:
    """Register a new utility meter at a post office (ops, regional in own region, or admin)."""
    office = db.get(PostOffice, office_id)
    if office is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Отделение не найдено",
        )
    verify_office_scope(current_user, office)

    meter = Meter(
        post_office_id=office_id,
        resource_type=payload.resource_type,
        serial_number=payload.serial_number.strip(),
        unit=payload.unit.strip(),
        installed_at=payload.installed_at,
        verification_interval_months=payload.verification_interval_months,
        next_verification_date=payload.next_verification_date,
        is_active=True,
    )
    db.add(meter)
    db.flush()

    write_audit_log(
        db=db,
        user=current_user,
        action="create",
        entity_type="meter",
        entity_id=meter.id,
        old_data=None,
        new_data={
            "post_office_id": office_id,
            "resource_type": meter.resource_type,
            "serial_number": meter.serial_number,
        },
        ip=request.client.host if request.client else None,
    )
    db.commit()
    db.refresh(meter)
    return build_meter_out(db, meter)


@readings_router.get(
    "",
    response_model=ReadingListResponse,
    summary="Реестр показаний счётчиков",
)
def list_readings(
    post_office_id: int | None = None,
    meter_id: int | None = None,
    resource_type: str | None = None,
    year: int | None = None,
    month: int | None = None,
    page: int = Query(default=1, ge=1),
    limit: int = Query(default=50, ge=1, le=200),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ReadingListResponse:
    """List meter readings filtered by office, meter, resource, and period within RBAC scope."""
    stmt = (
        select(MeterReading)
        .join(Meter, Meter.id == MeterReading.meter_id)
        .order_by(
            MeterReading.period_year.desc(),
            MeterReading.period_month.desc(),
            MeterReading.id.desc(),
        )
    )
    stmt = apply_reading_office_scope(stmt, current_user)

    if post_office_id is not None:
        stmt = stmt.where(MeterReading.post_office_id == post_office_id)
    if meter_id is not None:
        stmt = stmt.where(MeterReading.meter_id == meter_id)
    if resource_type:
        stmt = stmt.where(Meter.resource_type == resource_type)
    if year is not None:
        stmt = stmt.where(MeterReading.period_year == year)
    if month is not None:
        stmt = stmt.where(MeterReading.period_month == month)

    all_readings = db.scalars(stmt).all()
    total = len(all_readings)
    offset = (page - 1) * limit
    page_rows = all_readings[offset : offset + limit]

    office_ids = {r.post_office_id for r in page_rows}
    meter_ids = {r.meter_id for r in page_rows}
    offices_map = (
        {
            o.id: o
            for o in db.scalars(
                select(PostOffice).where(PostOffice.id.in_(office_ids))
            ).all()
        }
        if office_ids
        else {}
    )
    meters_map = (
        {
            m.id: m
            for m in db.scalars(select(Meter).where(Meter.id.in_(meter_ids))).all()
        }
        if meter_ids
        else {}
    )

    items = [
        build_reading_out(
            row,
            office=offices_map.get(row.post_office_id),
            meter=meters_map.get(row.meter_id),
        )
        for row in page_rows
    ]
    return ReadingListResponse(items=items, total=total)


@readings_router.post(
    "",
    response_model=ReadingCreateResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Передать показания счётчика",
)
def create_reading(
    payload: ReadingCreate,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ReadingCreateResponse | JSONResponse:
    """Record a meter reading with negative-delta rejection, 3x typo guard, and anomaly recalculation."""
    ip = request.client.host if request.client else None
    try:
        reading_out, anomalies = create_single_reading(
            db, current_user, payload, ip=ip
        )
    except PossibleTypoError as typo:
        return JSONResponse(
            status_code=status.HTTP_409_CONFLICT,
            content={
                "code": "POSSIBLE_TYPO",
                "message": typo.message,
                "calculated_consumption": typo.calculated_consumption,
                "avg_6m": typo.avg_6m,
            },
        )

    return ReadingCreateResponse(
        reading=reading_out,
        recalculated_anomalies=[
            RecalculatedAnomalyOut(
                id=a.id,
                post_office_id=a.post_office_id,
                resource_type=a.resource_type,
                period_year=a.period_year,
                period_month=a.period_month,
                anomaly_type=a.anomaly_type,
                severity=a.severity,
                is_safety_alert=a.is_safety_alert,
                deviation_pct=a.deviation_pct,
                overpay_rub_month=round(float(a.overpay_rub_month), 2),
                explanation_text=a.explanation_text,
                norm_ref=a.norm_ref,
                status=a.status,
            )
            for a in anomalies
        ],
    )


@readings_router.get(
    "/import/template",
    summary="Скачать шаблон импорта показаний (.xlsx)",
)
def download_import_template(
    _: User = Depends(get_current_user),
) -> StreamingResponse:
    """Return an XLSX template workbook for batch readings import."""
    content = build_import_template_bytes()
    return StreamingResponse(
        io.BytesIO(content),
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={
            "Content-Disposition": 'attachment; filename="readings_template.xlsx"'
        },
    )


@readings_router.post(
    "/import/preview",
    response_model=ImportPreviewResponse,
    summary="Предпросмотр пакетного импорта CSV/XLSX",
)
async def preview_import(
    file: UploadFile = File(...),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ImportPreviewResponse:
    """Parse and validate an uploaded CSV or XLSX file before commit."""
    data = await file.read(MAX_IMPORT_FILE_BYTES + 1)
    if len(data) == 0:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Загруженный файл пуст",
        )
    if len(data) > MAX_IMPORT_FILE_BYTES:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail="Размер файла превышает допустимый лимит 10 МБ",
        )
    return preview_readings_import(
        db, current_user, file.filename or "upload.csv", data
    )


@readings_router.post(
    "/import/commit",
    response_model=ImportCommitResponse,
    summary="Подтвердить импорт показаний",
)
def commit_import(
    payload: ImportCommitRequest,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ImportCommitResponse:
    """Commit validated import rows and recalculate anomalies."""
    return commit_readings_import(
        db,
        current_user,
        payload.rows,
        ip=request.client.host if request.client else None,
    )
