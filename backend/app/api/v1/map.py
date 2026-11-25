from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.security import get_current_user
from app.db.models.geo import Region
from app.db.models.office import PostOffice
from app.db.models.user import User
from app.db.session import get_db
from app.schemas.office import (
    MapOfficePoint,
    MapOfficesResponse,
    MapSummary,
    RegionOut,
)
from app.services.office_summary import (
    apply_office_scope_filter,
    compute_office_summaries,
)

router = APIRouter()


@router.get(
    "/offices",
    response_model=MapOfficesResponse,
    summary="Гео-слой карты сети ОПС с проблемными зонами",
)
def get_map_offices(
    region_id: int | None = None,
    office_type_code: str | None = None,
    resource_type: str | None = None,
    only_problems: bool = False,
    period_year: int | None = None,
    period_month: int | None = None,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> MapOfficesResponse:
    """Return lightweight geo slice of post offices with status, KPIs, and summary."""
    stmt = select(PostOffice).order_by(PostOffice.postal_code.asc())
    stmt = apply_office_scope_filter(stmt, current_user)

    if region_id is not None:
        stmt = stmt.where(PostOffice.region_id == region_id)
    if office_type_code:
        stmt = stmt.where(PostOffice.office_type_code == office_type_code)

    offices = db.scalars(stmt).all()
    summaries = compute_office_summaries(
        db,
        offices,
        period_year=period_year,
        period_month=period_month,
        resource_type=resource_type,
    )

    critical_count = 0
    warning_count = 0
    ok_count = 0
    points: list[MapOfficePoint] = []

    for office in offices:
        summary = summaries[office.id]
        if summary.status == "critical":
            critical_count += 1
        elif summary.status == "warning":
            warning_count += 1
        else:
            ok_count += 1

        if only_problems and summary.status == "ok":
            continue

        points.append(
            MapOfficePoint(
                id=office.id,
                postal_code=office.postal_code,
                name=office.name,
                address=office.address,
                region_id=office.region_id,
                office_type_code=office.office_type_code,
                lat=office.lat,
                lon=office.lon,
                efficiency_class=summary.efficiency_class,
                status=summary.status,  # type: ignore[arg-type]
                is_safety_alert=summary.is_safety_alert,
                cost_rub_month=summary.cost_rub_month,
                cost_per_m2=summary.cost_per_m2,
                top_problem_title=summary.top_problem_title,
                potential_saving_rub_month=summary.potential_saving_rub_month,
            )
        )

    reg_stmt = select(Region).order_by(Region.id.asc())
    if current_user.role == "regional" and current_user.region_id is not None:
        reg_stmt = reg_stmt.where(Region.id == current_user.region_id)
    elif region_id is not None:
        reg_stmt = reg_stmt.where(Region.id == region_id)

    regions = [RegionOut.model_validate(r) for r in db.scalars(reg_stmt).all()]

    return MapOfficesResponse(
        regions=regions,
        offices=points,
        summary=MapSummary(
            total=len(offices),
            critical=critical_count,
            warning=warning_count,
            ok=ok_count,
        ),
    )
