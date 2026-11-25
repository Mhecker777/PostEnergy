import io

from fastapi import APIRouter, Depends, Query, Request
from fastapi.responses import Response, StreamingResponse
from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.core.security import get_current_user
from app.db.models.office import PostOffice
from app.db.models.user import User
from app.db.session import get_db
from app.schemas.office import OfficeStatusLiteral
from app.services.custom_fields import (
    apply_custom_field_filters,
    parse_custom_field_filters,
)
from app.services.exporter import (
    export_offices_xlsx,
    export_readings_1c_csv,
    export_recommendations_xlsx,
)
from app.services.office_summary import (
    apply_office_scope_filter,
    compute_office_summaries,
)

router = APIRouter()

XLSX_MEDIA_TYPE = (
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
)


@router.get(
    "/offices.xlsx",
    summary="Экспорт реестра ОПС в Excel (.xlsx) с пользовательскими полями",
)
def download_offices_xlsx(
    request: Request,
    search: str | None = None,
    region_id: int | None = None,
    office_type_code: str | None = None,
    efficiency_class: str | None = None,
    office_status: OfficeStatusLiteral | None = Query(default=None, alias="status"),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> StreamingResponse:
    """Export filtered post offices with active custom fields to XLSX."""
    stmt = select(PostOffice).order_by(PostOffice.postal_code.asc())
    stmt = apply_office_scope_filter(stmt, current_user)

    if search and search.strip():
        pattern = f"%{search.strip()}%"
        stmt = stmt.where(
            or_(
                PostOffice.postal_code.ilike(pattern),
                PostOffice.name.ilike(pattern),
                PostOffice.address.ilike(pattern),
            )
        )
    if region_id is not None:
        stmt = stmt.where(PostOffice.region_id == region_id)
    if office_type_code:
        stmt = stmt.where(PostOffice.office_type_code == office_type_code)

    cf_filters = parse_custom_field_filters(db, "post_office", request.query_params)
    if cf_filters:
        stmt = apply_custom_field_filters(stmt, PostOffice.custom_fields, cf_filters)

    offices = list(db.scalars(stmt).all())
    if efficiency_class or office_status:
        summaries = compute_office_summaries(db, offices)
        offices = [
            o
            for o in offices
            if (not efficiency_class or summaries[o.id].efficiency_class == efficiency_class)
            and (not office_status or summaries[o.id].status == office_status)
        ]

    payload = export_offices_xlsx(db, offices)
    return StreamingResponse(
        io.BytesIO(payload),
        media_type=XLSX_MEDIA_TYPE,
        headers={"Content-Disposition": 'attachment; filename="offices_export.xlsx"'},
    )


@router.get(
    "/readings-1c.csv",
    summary="Выгрузка показаний для 1С / русского Excel (UTF-8 BOM, ;)",
)
def download_readings_1c_csv(
    year: int | None = None,
    month: int | None = None,
    region_id: int | None = None,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Response:
    """Export meter readings in UTF-8 BOM CSV with semicolon delimiter."""
    csv_bytes = export_readings_1c_csv(
        db,
        current_user,
        year=year,
        month=month,
        region_id=region_id,
    )
    return Response(
        content=csv_bytes,
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": 'attachment; filename="readings_1c.csv"'},
    )


@router.get(
    "/recommendations.xlsx",
    summary="Экспорт рекомендаций и расчётов окупаемости в Excel (.xlsx)",
)
def download_recommendations_xlsx(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> StreamingResponse:
    """Export energy-saving recommendations to XLSX."""
    payload = export_recommendations_xlsx(db, current_user)
    return StreamingResponse(
        io.BytesIO(payload),
        media_type=XLSX_MEDIA_TYPE,
        headers={
            "Content-Disposition": 'attachment; filename="recommendations_export.xlsx"'
        },
    )
