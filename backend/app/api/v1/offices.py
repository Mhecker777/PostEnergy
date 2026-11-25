from pathlib import Path
import secrets
from uuid import uuid4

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
from sqlalchemy import or_, select
from sqlalchemy.orm import Session, selectinload

from app.core.audit import write_audit_log
from app.core.config import settings
from app.core.security import (
    get_current_user,
    hash_password,
    require_roles,
    verify_office_scope,
)
from app.db.models.geo import Region
from app.db.models.office import Meter, PostOffice
from app.db.models.user import User
from app.db.session import get_db
from app.schemas.auth import (
    OfficeStaffCreate,
    OfficeStaffCredentialsOut,
    OfficeStaffOut,
    OfficeStaffResetPassword,
)
from app.schemas.office import (
    EquipmentShortOut,
    MeterShortOut,
    OfficeCreate,
    OfficeDetail,
    OfficeLatestKPIs,
    OfficeListItem,
    OfficeListResponse,
    OfficePhotoUploadResponse,
    OfficeStatusLiteral,
    OfficeUpdate,
)
from app.services.custom_fields import (
    apply_custom_field_filters,
    parse_custom_field_filters,
    validate_custom_fields,
)
from app.services.office_summary import (
    apply_office_scope_filter,
    compute_office_summaries,
    get_regions_map,
)

router = APIRouter()

MAX_PHOTO_SIZE_BYTES = 5 * 1024 * 1024
ALLOWED_PHOTO_MIME_TYPES = {
    "image/jpeg": ".jpg",
    "image/png": ".png",
    "image/webp": ".webp",
}
ALLOWED_PHOTO_EXTENSIONS = {".jpg", ".jpeg", ".png", ".webp"}
MANAGER_ALLOWED_UPDATE_FIELDS = {"work_schedule", "manager_name", "engineer_name"}


def _is_valid_image_magic(content: bytes, ext: str) -> bool:
    if ext in (".jpg", ".jpeg"):
        return content.startswith(b"\xff\xd8\xff")
    if ext == ".png":
        return content.startswith(b"\x89PNG\r\n\x1a\n")
    if ext == ".webp":
        return len(content) >= 12 and content[:4] == b"RIFF" and content[8:12] == b"WEBP"
    return False


def _build_office_detail(db: Session, office: PostOffice) -> OfficeDetail:
    regions = get_regions_map(db)
    region = regions.get(office.region_id)
    summary = compute_office_summaries(db, [office])[office.id]
    return OfficeDetail(
        id=office.id,
        postal_code=office.postal_code,
        name=office.name,
        region_id=office.region_id,
        region_name=region.name if region else "",
        office_type_code=office.office_type_code,
        address=office.address,
        lat=office.lat,
        lon=office.lon,
        area_m2=office.area_m2,
        floors=office.floors,
        work_schedule=office.work_schedule,
        monthly_visitors=office.monthly_visitors,
        heating_type=office.heating_type,
        manager_name=office.manager_name,
        engineer_name=office.engineer_name,
        photos_json=list(office.photos_json or []),
        custom_fields=dict(office.custom_fields or {}),
        created_at=office.created_at,
        efficiency_class=summary.efficiency_class,
        status=summary.status,  # type: ignore[arg-type]
        is_safety_alert=summary.is_safety_alert,
        open_anomalies_count=summary.open_anomalies_count,
        latest_kpis=OfficeLatestKPIs(
            period_year=summary.period_year,
            period_month=summary.period_month,
            cost_rub_month=summary.cost_rub_month,
            cost_per_m2=summary.cost_per_m2,
            cost_per_visitor=summary.cost_per_visitor,
            potential_saving_rub_month=summary.potential_saving_rub_month,
        ),
        meters=[MeterShortOut.model_validate(m) for m in office.meters],
        equipment=[EquipmentShortOut.model_validate(e) for e in office.equipment_items],
    )


@router.get("", response_model=OfficeListResponse, summary="Реестр отделений почтовой связи")
def list_offices(
    request: Request,
    search: str | None = None,
    region_id: int | None = None,
    office_type_code: str | None = None,
    efficiency_class: str | None = None,
    office_status: OfficeStatusLiteral | None = Query(default=None, alias="status"),
    page: int = Query(default=1, ge=1),
    limit: int = Query(default=50, ge=1, le=200),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> OfficeListResponse:
    """List post offices with RBAC scope, base filters, and whitelisted cf_* JSONB filters."""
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

    offices = db.scalars(stmt).all()
    summaries = compute_office_summaries(db, offices)
    regions = get_regions_map(db)

    items: list[OfficeListItem] = []
    for office in offices:
        summary = summaries[office.id]
        if efficiency_class and summary.efficiency_class != efficiency_class:
            continue
        if office_status and summary.status != office_status:
            continue
        region = regions.get(office.region_id)
        items.append(
            OfficeListItem(
                id=office.id,
                postal_code=office.postal_code,
                name=office.name,
                region_id=office.region_id,
                region_name=region.name if region else "",
                office_type_code=office.office_type_code,
                address=office.address,
                lat=office.lat,
                lon=office.lon,
                area_m2=office.area_m2,
                floors=office.floors,
                monthly_visitors=office.monthly_visitors,
                heating_type=office.heating_type,
                efficiency_class=summary.efficiency_class,
                status=summary.status,  # type: ignore[arg-type]
                is_safety_alert=summary.is_safety_alert,
                cost_rub_month=summary.cost_rub_month,
                cost_per_m2=summary.cost_per_m2,
                open_anomalies_count=summary.open_anomalies_count,
                custom_fields=dict(office.custom_fields or {}),
            )
        )

    total = len(items)
    offset = (page - 1) * limit
    paged_items = items[offset : offset + limit]
    return OfficeListResponse(items=paged_items, total=total)


@router.post(
    "",
    response_model=OfficeDetail,
    status_code=status.HTTP_201_CREATED,
    summary="Создать новое отделение почтовой связи",
)
def create_office(
    payload: OfficeCreate,
    request: Request,
    current_user: User = Depends(require_roles("regional", "admin")),
    db: Session = Depends(get_db),
) -> OfficeDetail:
    """Create a post office (regional within own region, or admin)."""
    if (
        current_user.role == "regional"
        and current_user.region_id != payload.region_id
    ):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Региональный менеджер может создавать отделения только в своём регионе",
        )

    if db.get(Region, payload.region_id) is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Указанный регион не найден",
        )

    postal_code = payload.postal_code.strip()
    existing = db.scalar(
        select(PostOffice).where(PostOffice.postal_code == postal_code)
    )
    if existing is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Отделение с индексом {postal_code} уже существует",
        )

    validated_cf = validate_custom_fields(
        db, "post_office", payload.custom_fields, partial=False
    )

    office = PostOffice(
        postal_code=postal_code,
        name=payload.name.strip(),
        region_id=payload.region_id,
        office_type_code=payload.office_type_code.strip(),
        address=payload.address.strip(),
        lat=payload.lat,
        lon=payload.lon,
        area_m2=payload.area_m2,
        floors=payload.floors,
        work_schedule=payload.work_schedule.strip(),
        monthly_visitors=payload.monthly_visitors,
        heating_type=payload.heating_type,
        manager_name=payload.manager_name,
        engineer_name=payload.engineer_name,
        photos_json=[],
        custom_fields=validated_cf,
    )
    db.add(office)
    db.flush()

    for meter_in in payload.initial_meters:
        db.add(
            Meter(
                post_office_id=office.id,
                resource_type=meter_in.resource_type,
                serial_number=meter_in.serial_number.strip(),
                unit=meter_in.unit.strip(),
                installed_at=meter_in.installed_at,
                verification_interval_months=meter_in.verification_interval_months,
                next_verification_date=meter_in.next_verification_date,
                is_active=True,
            )
        )
    if payload.initial_meters:
        db.flush()

    write_audit_log(
        db=db,
        user=current_user,
        action="create",
        entity_type="post_office",
        entity_id=office.id,
        old_data=None,
        new_data={
            "postal_code": office.postal_code,
            "name": office.name,
            "region_id": office.region_id,
        },
        ip=request.client.host if request.client else None,
    )
    db.commit()
    loaded = db.scalar(
        select(PostOffice)
        .options(selectinload(PostOffice.meters), selectinload(PostOffice.equipment_items))
        .where(PostOffice.id == office.id)
    )
    assert loaded is not None
    return _build_office_detail(db, loaded)


@router.get("/{office_id}", response_model=OfficeDetail, summary="Карточка отделения")
def get_office_detail(
    office_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> OfficeDetail:
    """Return full post office card with meters, equipment, custom fields, and KPIs."""
    office = db.scalar(
        select(PostOffice)
        .options(selectinload(PostOffice.meters), selectinload(PostOffice.equipment_items))
        .where(PostOffice.id == office_id)
    )
    if office is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Отделение не найдено",
        )
    verify_office_scope(current_user, office)
    return _build_office_detail(db, office)


@router.patch("/{office_id}", response_model=OfficeDetail, summary="Обновить данные отделения")
def update_office(
    office_id: int,
    payload: OfficeUpdate,
    request: Request,
    current_user: User = Depends(require_roles("manager", "ops", "regional", "admin")),
    db: Session = Depends(get_db),
) -> OfficeDetail:
    """Update post office fields with role-based restrictions and audit logging."""
    office = db.scalar(
        select(PostOffice)
        .options(selectinload(PostOffice.meters), selectinload(PostOffice.equipment_items))
        .where(PostOffice.id == office_id)
    )
    if office is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Отделение не найдено",
        )
    verify_office_scope(current_user, office)

    updates = payload.model_dump(exclude_unset=True)
    if current_user.role == "manager":
        disallowed = set(updates.keys()) - MANAGER_ALLOWED_UPDATE_FIELDS
        if disallowed:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Руководитель ОПС может изменять только контакты и график работы своего отделения",
            )

    old_data: dict[str, object] = {}
    new_data: dict[str, object] = {}

    if "custom_fields" in updates:
        raw_cf = updates.pop("custom_fields") or {}
        validated_partial = validate_custom_fields(
            db, "post_office", raw_cf, partial=True
        )
        merged_cf = {**dict(office.custom_fields or {}), **validated_partial}
        if merged_cf != office.custom_fields:
            old_data["custom_fields"] = dict(office.custom_fields or {})
            new_data["custom_fields"] = merged_cf
            office.custom_fields = merged_cf

    for field_name, new_val in updates.items():
        if isinstance(new_val, str):
            new_val = new_val.strip()
        old_val = getattr(office, field_name)
        if old_val != new_val:
            old_data[field_name] = old_val
            new_data[field_name] = new_val
            setattr(office, field_name, new_val)

    if new_data:
        write_audit_log(
            db=db,
            user=current_user,
            action="update",
            entity_type="post_office",
            entity_id=office.id,
            old_data=old_data,
            new_data=new_data,
            ip=request.client.host if request.client else None,
        )
    db.commit()
    db.refresh(office)
    return _build_office_detail(db, office)


@router.post(
    "/{office_id}/photos",
    response_model=OfficePhotoUploadResponse,
    summary="Загрузить фото отделения",
)
async def upload_office_photo(
    office_id: int,
    request: Request,
    file: UploadFile = File(...),
    current_user: User = Depends(require_roles("manager", "ops", "regional", "admin")),
    db: Session = Depends(get_db),
) -> OfficePhotoUploadResponse:
    """Validate MIME/size (<=5 MB) and store office photo under a UUID filename."""
    office = db.get(PostOffice, office_id)
    if office is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Отделение не найдено",
        )
    verify_office_scope(current_user, office)

    content_type = (file.content_type or "").lower()
    if content_type not in ALLOWED_PHOTO_MIME_TYPES:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Разрешены только изображения JPEG, PNG или WebP",
        )

    orig_ext = Path(file.filename or "").suffix.lower()
    if orig_ext and orig_ext not in ALLOWED_PHOTO_EXTENSIONS:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Недопустимое расширение файла изображения",
        )

    data = await file.read(MAX_PHOTO_SIZE_BYTES + 1)
    if len(data) == 0:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Загруженный файл пуст",
        )
    if len(data) > MAX_PHOTO_SIZE_BYTES:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail="Размер фото превышает допустимый лимит 5 МБ",
        )

    ext = ALLOWED_PHOTO_MIME_TYPES[content_type]
    if not _is_valid_image_magic(data, ext):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Содержимое файла не соответствует формату изображения",
        )

    target_dir = Path(settings.UPLOADS_DIR) / "offices"
    target_dir.mkdir(parents=True, exist_ok=True)
    filename = f"{uuid4().hex}{ext}"
    (target_dir / filename).write_bytes(data)

    url = f"/uploads/offices/{filename}"
    updated_photos = [*list(office.photos_json or []), url]
    office.photos_json = updated_photos

    write_audit_log(
        db=db,
        user=current_user,
        action="update",
        entity_type="post_office",
        entity_id=office.id,
        old_data={"photos_count": len(updated_photos) - 1},
        new_data={"added_photo": url},
        ip=request.client.host if request.client else None,
    )
    db.commit()
    return OfficePhotoUploadResponse(url=url, photos=updated_photos)


def _serialize_office_staff(user: User) -> OfficeStaffOut:
    demo_pw = "demo1234" if (user.is_demo and settings.DEMO_MODE) else None
    return OfficeStaffOut(
        id=user.id,
        email=user.email,
        full_name=user.full_name,
        role=user.role,  # type: ignore[arg-type]
        region_id=user.region_id,
        post_office_id=user.post_office_id,
        is_demo=user.is_demo,
        demo_password=demo_pw,
        created_at=user.created_at,
    )


def _generate_staff_email(db: Session, role: str, postal_code: str) -> str:
    prefix = "manager" if role == "manager" else "staff"
    clean_code = "".join(ch for ch in postal_code if ch.isalnum()) or "ops"
    candidate = f"{prefix}.{clean_code}@post-energy.ru"
    if db.scalar(select(User.id).where(User.email == candidate)) is None:
        return candidate
    idx = 2
    while True:
        numbered = f"{prefix}.{clean_code}.{idx}@post-energy.ru"
        if db.scalar(select(User.id).where(User.email == numbered)) is None:
            return numbered
        idx += 1


@router.get(
    "/{office_id}/staff",
    response_model=list[OfficeStaffOut],
    summary="Сотрудники и управляющие отделения",
)
def list_office_staff(
    office_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[OfficeStaffOut]:
    """List user accounts assigned to a post office within RBAC scope."""
    office = db.get(PostOffice, office_id)
    if office is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Отделение не найдено",
        )
    verify_office_scope(current_user, office)
    users = db.scalars(
        select(User)
        .where(User.post_office_id == office_id)
        .order_by(User.role.asc(), User.id.asc())
    ).all()
    return [_serialize_office_staff(u) for u in users]


@router.post(
    "/{office_id}/staff",
    response_model=OfficeStaffCredentialsOut,
    status_code=status.HTTP_201_CREATED,
    summary="Создать учётную запись сотрудника или управляющего ОПС",
)
def create_office_staff(
    office_id: int,
    payload: OfficeStaffCreate,
    request: Request,
    current_user: User = Depends(require_roles("manager", "ops", "regional", "admin")),
    db: Session = Depends(get_db),
) -> OfficeStaffCredentialsOut:
    """Create a staff or manager account bound to a post office and return credentials."""
    office = db.get(PostOffice, office_id)
    if office is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Отделение не найдено",
        )
    verify_office_scope(current_user, office)

    if current_user.role == "manager" and payload.role != "staff":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Руководитель ОПС может создавать только учётные записи сотрудников (staff)",
        )

    raw_email = (payload.email or "").strip().lower()
    email = raw_email if raw_email else _generate_staff_email(db, payload.role, office.postal_code)
    if "@" not in email or len(email) < 5:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Укажите корректный email для входа",
        )
    if db.scalar(select(User.id).where(User.email == email)) is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Пользователь с логином {email} уже существует",
        )

    plain_password = (payload.password or "").strip() or f"Post{secrets.randbelow(900000) + 100000}"
    new_user = User(
        email=email,
        password_hash=hash_password(plain_password),
        full_name=payload.full_name.strip(),
        role=payload.role,
        region_id=office.region_id,
        post_office_id=office.id,
        is_demo=False,
    )
    db.add(new_user)
    db.flush()

    if payload.role == "manager" and not office.manager_name:
        office.manager_name = new_user.full_name

    write_audit_log(
        db=db,
        user=current_user,
        action="create",
        entity_type="user",
        entity_id=new_user.id,
        old_data=None,
        new_data={
            "email": new_user.email,
            "role": new_user.role,
            "post_office_id": office.id,
        },
        ip=request.client.host if request.client else None,
    )
    db.commit()
    db.refresh(new_user)
    return OfficeStaffCredentialsOut(
        user=_serialize_office_staff(new_user),
        email=new_user.email,
        password=plain_password,
    )


@router.post(
    "/{office_id}/staff/{user_id}/reset-password",
    response_model=OfficeStaffCredentialsOut,
    summary="Сбросить и показать пароль сотрудника или управляющего ОПС",
)
def reset_office_staff_password(
    office_id: int,
    user_id: int,
    payload: OfficeStaffResetPassword,
    request: Request,
    current_user: User = Depends(require_roles("manager", "ops", "regional", "admin")),
    db: Session = Depends(get_db),
) -> OfficeStaffCredentialsOut:
    """Reset password for an office employee/manager and return the new credentials."""
    office = db.get(PostOffice, office_id)
    if office is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Отделение не найдено",
        )
    verify_office_scope(current_user, office)

    target_user = db.get(User, user_id)
    if target_user is None or target_user.post_office_id != office.id:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Сотрудник этого отделения не найден",
        )
    if current_user.role == "manager" and target_user.role != "staff":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Руководитель ОПС может сбрасывать пароль только сотрудникам (staff)",
        )

    plain_password = (payload.password or "").strip() or f"Post{secrets.randbelow(900000) + 100000}"
    target_user.password_hash = hash_password(plain_password)

    write_audit_log(
        db=db,
        user=current_user,
        action="update",
        entity_type="user",
        entity_id=target_user.id,
        old_data={"password_reset": False},
        new_data={"password_reset": True, "email": target_user.email},
        ip=request.client.host if request.client else None,
    )
    db.commit()
    db.refresh(target_user)
    return OfficeStaffCredentialsOut(
        user=_serialize_office_staff(target_user),
        email=target_user.email,
        password=plain_password,
    )
