from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.audit import write_audit_log
from app.core.security import get_current_user, require_roles, verify_office_scope
from app.db.models.analytics import Anomaly, Recommendation
from app.db.models.office import PostOffice
from app.db.models.user import User
from app.db.session import get_db
from app.schemas.analytics import (
    AnomalyOut,
    AnomalyStatusLiteral,
    AnomalyStatusUpdate,
    CompareOfficeRow,
    HrRatingResponse,
    NetworkAnalyticsResponse,
    OfficeAnalyticsResponse,
    RecommendationOut,
    RecommendationStatusLiteral,
    RecommendationStatusUpdate,
    WhatIfRequest,
    WhatIfResponse,
)
from app.services.analytics_queries import (
    build_compare_table,
    build_hr_rating,
    build_network_analytics,
    build_office_analytics,
)
from app.services.simulator import run_what_if_simulation

router = APIRouter()


def _scoped_office_ids(db: Session, user: User) -> set[int]:
    if user.role in ("ops", "admin"):
        return set(db.scalars(select(PostOffice.id)).all())
    if user.role in ("staff", "manager"):
        return {user.post_office_id} if user.post_office_id is not None else set()
    if user.role == "regional":
        if user.region_id is None:
            return set()
        return set(
            db.scalars(
                select(PostOffice.id).where(PostOffice.region_id == user.region_id)
            ).all()
        )
    return set()


@router.get(
    "/network",
    response_model=NetworkAnalyticsResponse,
    summary="Сводная аналитика по сети или региону",
)
def get_network_analytics(
    year: int | None = None,
    month: int | None = None,
    region_id: int | None = None,
    normalize_gsop: bool = False,
    _: User = Depends(require_roles("ops", "regional", "admin")),
    db: Session = Depends(get_db),
) -> NetworkAnalyticsResponse:
    """Return network-wide or regional KPIs, time series (with GSOP toggle), breakdowns, and top-5 lists."""
    return build_network_analytics(
        db,
        year=year,
        month=month,
        region_id=region_id,
        normalize_gsop=normalize_gsop,
    )


@router.get(
    "/office/{office_id}",
    response_model=OfficeAnalyticsResponse,
    summary="Детальная аналитика и ГСОП по отделению",
)
def get_office_analytics(
    office_id: int,
    year: int | None = None,
    month: int | None = None,
    normalize_gsop: bool = False,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> OfficeAnalyticsResponse:
    """Return office KPIs, efficiency class, GSOP verdict, cluster benchmark, anomalies, and recommendations."""
    office = db.get(PostOffice, office_id)
    if office is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Отделение не найдено",
        )
    verify_office_scope(current_user, office)
    return build_office_analytics(
        db,
        office,
        year=year,
        month=month,
        normalize_gsop=normalize_gsop,
    )


@router.get(
    "/compare",
    response_model=list[CompareOfficeRow],
    summary="Таблица сравнения отделений по EnPI и YoY",
)
def compare_offices(
    region_id: int | None = None,
    office_type_code: str | None = None,
    year: int | None = None,
    month: int | None = None,
    current_user: User = Depends(require_roles("ops", "regional", "admin")),
    db: Session = Depends(get_db),
) -> list[CompareOfficeRow]:
    """Compare offices by unit metrics (kWh/m², Gcal/(m²·GSOP), ₽/m², ₽/visitor, YoY %)."""
    effective_region = (
        current_user.region_id
        if current_user.role == "regional" and region_id is None
        else region_id
    )
    return build_compare_table(
        db,
        region_id=effective_region,
        office_type_code=office_type_code,
        year=year,
        month=month,
    )


@router.get(
    "/anomalies",
    response_model=list[AnomalyOut],
    summary="Список выявленных аномалий",
)
def list_anomalies(
    post_office_id: int | None = None,
    severity: str | None = None,
    anom_status: AnomalyStatusLiteral | None = Query(default=None, alias="status"),
    is_safety_alert: bool | None = None,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[AnomalyOut]:
    """List anomalies filtered by office, severity, status, and safety alert flag within RBAC scope."""
    allowed_ids = _scoped_office_ids(db, current_user)
    if not allowed_ids:
        return []

    stmt = (
        select(Anomaly)
        .where(Anomaly.post_office_id.in_(allowed_ids))
        .order_by(
            Anomaly.is_safety_alert.desc(),
            Anomaly.overpay_rub_month.desc(),
            Anomaly.id.desc(),
        )
    )
    if post_office_id is not None:
        stmt = stmt.where(Anomaly.post_office_id == post_office_id)
    if severity:
        stmt = stmt.where(Anomaly.severity == severity)
    if anom_status is not None:
        stmt = stmt.where(Anomaly.status == anom_status)
    if is_safety_alert is not None:
        stmt = stmt.where(Anomaly.is_safety_alert.is_(is_safety_alert))

    rows = db.scalars(stmt).all()
    offices_map = {
        o.id: o
        for o in db.scalars(
            select(PostOffice).where(PostOffice.id.in_(allowed_ids))
        ).all()
    }
    return [
        AnomalyOut(
            id=a.id,
            post_office_id=a.post_office_id,
            postal_code=offices_map[a.post_office_id].postal_code
            if a.post_office_id in offices_map
            else None,
            post_office_name=offices_map[a.post_office_id].name
            if a.post_office_id in offices_map
            else None,
            resource_type=a.resource_type,
            period_year=a.period_year,
            period_month=a.period_month,
            anomaly_type=a.anomaly_type,
            severity=a.severity,
            is_safety_alert=a.is_safety_alert,
            actual_value=a.actual_value,
            baseline_value=a.baseline_value,
            deviation_pct=a.deviation_pct,
            overpay_rub_month=round(float(a.overpay_rub_month), 2),
            explanation_text=a.explanation_text,
            norm_ref=a.norm_ref,
            status=a.status,
            created_at=a.created_at,
        )
        for a in rows
    ]


@router.patch(
    "/anomalies/{anomaly_id}",
    response_model=AnomalyOut,
    summary="Обновить статус аномалии",
)
def update_anomaly_status(
    anomaly_id: int,
    payload: AnomalyStatusUpdate,
    request: Request,
    current_user: User = Depends(require_roles("manager", "ops", "regional", "admin")),
    db: Session = Depends(get_db),
) -> AnomalyOut:
    """Update anomaly status (acknowledged/resolved) with RBAC check and audit log."""
    anomaly = db.get(Anomaly, anomaly_id)
    if anomaly is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Аномалия не найдена",
        )
    office = db.get(PostOffice, anomaly.post_office_id)
    assert office is not None
    verify_office_scope(current_user, office)

    old_status = anomaly.status
    anomaly.status = payload.status
    if old_status != payload.status:
        write_audit_log(
            db=db,
            user=current_user,
            action="update",
            entity_type="anomaly",
            entity_id=anomaly.id,
            old_data={"status": old_status},
            new_data={"status": payload.status},
            ip=request.client.host if request.client else None,
        )
    db.commit()
    db.refresh(anomaly)

    return AnomalyOut(
        id=anomaly.id,
        post_office_id=anomaly.post_office_id,
        postal_code=office.postal_code,
        post_office_name=office.name,
        resource_type=anomaly.resource_type,
        period_year=anomaly.period_year,
        period_month=anomaly.period_month,
        anomaly_type=anomaly.anomaly_type,
        severity=anomaly.severity,
        is_safety_alert=anomaly.is_safety_alert,
        actual_value=anomaly.actual_value,
        baseline_value=anomaly.baseline_value,
        deviation_pct=anomaly.deviation_pct,
        overpay_rub_month=round(float(anomaly.overpay_rub_month), 2),
        explanation_text=anomaly.explanation_text,
        norm_ref=anomaly.norm_ref,
        status=anomaly.status,
        created_at=anomaly.created_at,
    )


@router.get(
    "/recommendations",
    response_model=list[RecommendationOut],
    summary="Реестр рекомендаций по энергосбережению",
)
def list_recommendations(
    post_office_id: int | None = None,
    rec_status: RecommendationStatusLiteral | None = Query(default=None, alias="status"),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[RecommendationOut]:
    """List actionable recommendations filtered by office and status within RBAC scope."""
    allowed_ids = _scoped_office_ids(db, current_user)
    if not allowed_ids:
        return []

    stmt = (
        select(Recommendation)
        .where(Recommendation.post_office_id.in_(allowed_ids))
        .order_by(Recommendation.saving_rub_year.desc(), Recommendation.id.desc())
    )
    if post_office_id is not None:
        stmt = stmt.where(Recommendation.post_office_id == post_office_id)
    if rec_status is not None:
        stmt = stmt.where(Recommendation.status == rec_status)

    rows = db.scalars(stmt).all()
    offices_map = {
        o.id: o
        for o in db.scalars(
            select(PostOffice).where(PostOffice.id.in_(allowed_ids))
        ).all()
    }
    return [
        RecommendationOut(
            id=r.id,
            post_office_id=r.post_office_id,
            postal_code=offices_map[r.post_office_id].postal_code
            if r.post_office_id in offices_map
            else None,
            post_office_name=offices_map[r.post_office_id].name
            if r.post_office_id in offices_map
            else None,
            anomaly_id=r.anomaly_id,
            measure_code=r.measure_code,
            title=r.title,
            explanation_text=r.explanation_text,
            action_steps_json=list(r.action_steps_json or []),
            saving_rub_month=round(float(r.saving_rub_month), 2),
            saving_rub_year=round(float(r.saving_rub_year), 2),
            capex_rub=round(float(r.capex_rub), 2),
            payback_months=r.payback_months,
            norm_ref=r.norm_ref,
            status=r.status,
            created_at=r.created_at,
        )
        for r in rows
    ]


@router.patch(
    "/recommendations/{recommendation_id}",
    response_model=RecommendationOut,
    summary="Обновить статус рекомендации",
)
def update_recommendation_status(
    recommendation_id: int,
    payload: RecommendationStatusUpdate,
    request: Request,
    current_user: User = Depends(require_roles("manager", "ops", "regional", "admin")),
    db: Session = Depends(get_db),
) -> RecommendationOut:
    """Update recommendation status with RBAC check and audit log."""
    rec = db.get(Recommendation, recommendation_id)
    if rec is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Рекомендация не найдена",
        )
    office = db.get(PostOffice, rec.post_office_id)
    assert office is not None
    verify_office_scope(current_user, office)

    old_status = rec.status
    rec.status = payload.status
    if old_status != payload.status:
        write_audit_log(
            db=db,
            user=current_user,
            action="update",
            entity_type="recommendation",
            entity_id=rec.id,
            old_data={"status": old_status},
            new_data={"status": payload.status},
            ip=request.client.host if request.client else None,
        )
    db.commit()
    db.refresh(rec)

    return RecommendationOut(
        id=rec.id,
        post_office_id=rec.post_office_id,
        postal_code=office.postal_code,
        post_office_name=office.name,
        anomaly_id=rec.anomaly_id,
        measure_code=rec.measure_code,
        title=rec.title,
        explanation_text=rec.explanation_text,
        action_steps_json=list(rec.action_steps_json or []),
        saving_rub_month=round(float(rec.saving_rub_month), 2),
        saving_rub_year=round(float(rec.saving_rub_year), 2),
        capex_rub=round(float(rec.capex_rub), 2),
        payback_months=rec.payback_months,
        norm_ref=rec.norm_ref,
        status=rec.status,
        created_at=rec.created_at,
    )


@router.post(
    "/what-if",
    response_model=WhatIfResponse,
    summary="Симулятор энергосберегающих мер «Что если»",
)
def simulate_what_if(
    payload: WhatIfRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> WhatIfResponse:
    """Run non-overlapping What-If energy savings simulation for network, region, or office."""
    if payload.scope == "office":
        if payload.post_office_id is None:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="Для scope='office' необходимо указать post_office_id",
            )
        office = db.get(PostOffice, payload.post_office_id)
        if office is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Отделение не найдено",
            )
        verify_office_scope(current_user, office)
    elif current_user.role in ("staff", "manager"):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Недостаточно прав для симуляции по сети или региону",
        )

    return run_what_if_simulation(db, payload)


@router.get(
    "/hr-rating",
    response_model=HrRatingResponse,
    summary="HR-рейтинг «Зелёных ОПС» (0–100 баллов)",
)
def get_hr_rating(
    region_id: int | None = None,
    _: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> HrRatingResponse:
    """Return composite Green Office HR leaderboard (50% energy, 30% SLA, 20% discipline)."""
    return build_hr_rating(db, region_id=region_id)
