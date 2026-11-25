from datetime import date, datetime, timedelta, timezone
from decimal import Decimal
from pathlib import Path
import statistics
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
from sqlalchemy import Select, select
from sqlalchemy.orm import Session

from app.core.audit import write_audit_log
from app.core.config import settings
from app.core.security import get_current_user, verify_office_scope
from app.db.models.analytics import MaintenanceTask
from app.db.models.office import Meter, MeterReading, PostOffice
from app.db.models.user import User
from app.db.session import get_db
from app.schemas.tasks import (
    TaskCreate,
    TaskOut,
    TaskProofPhotoResponse,
    TaskStatusLiteral,
    TaskTypeLiteral,
    TaskUpdate,
    VerificationRiskItem,
    VerificationRiskResponse,
)
from app.services.custom_fields import validate_custom_fields

router = APIRouter()

MAX_PROOF_PHOTO_BYTES = 5 * 1024 * 1024
ALLOWED_PHOTO_MIME_TYPES = {
    "image/jpeg": ".jpg",
    "image/png": ".png",
    "image/webp": ".webp",
}
ALLOWED_PHOTO_EXTENSIONS = {".jpg", ".jpeg", ".png", ".webp"}


def _is_valid_image_magic(content: bytes, ext: str) -> bool:
    if ext in (".jpg", ".jpeg"):
        return content.startswith(b"\xff\xd8\xff")
    if ext == ".png":
        return content.startswith(b"\x89PNG\r\n\x1a\n")
    if ext == ".webp":
        return len(content) >= 12 and content[:4] == b"RIFF" and content[8:12] == b"WEBP"
    return False


def _apply_task_scope_filter(stmt: Select, user: User) -> Select:
    if user.role in ("ops", "admin"):
        return stmt
    if user.role in ("staff", "manager"):
        if user.post_office_id is None:
            return stmt.where(MaintenanceTask.id == -1)
        return stmt.where(MaintenanceTask.post_office_id == user.post_office_id)
    if user.role == "regional":
        if user.region_id is None:
            return stmt.where(MaintenanceTask.id == -1)
        office_ids_subq = select(PostOffice.id).where(
            PostOffice.region_id == user.region_id
        )
        return stmt.where(MaintenanceTask.post_office_id.in_(office_ids_subq))
    return stmt.where(MaintenanceTask.id == -1)


def _apply_office_scope_filter_on_offices(stmt: Select, user: User) -> Select:
    if user.role in ("ops", "admin"):
        return stmt
    if user.role in ("staff", "manager"):
        if user.post_office_id is None:
            return stmt.where(PostOffice.id == -1)
        return stmt.where(PostOffice.id == user.post_office_id)
    if user.role == "regional":
        if user.region_id is None:
            return stmt.where(PostOffice.id == -1)
        return stmt.where(PostOffice.region_id == user.region_id)
    return stmt.where(PostOffice.id == -1)


def _serialize_task(
    task: MaintenanceTask,
    office: PostOffice | None = None,
) -> TaskOut:
    return TaskOut(
        id=task.id,
        post_office_id=task.post_office_id,
        postal_code=office.postal_code if office else None,
        post_office_name=office.name if office else None,
        meter_id=task.meter_id,
        task_type_code=task.task_type_code,
        title=task.title,
        description=task.description,
        contractor_name=task.contractor_name,
        status=task.status,
        due_date=task.due_date,
        completed_at=task.completed_at,
        recurrence_rule=task.recurrence_rule,
        estimated_cost_rub=(
            round(float(task.estimated_cost_rub), 2)
            if task.estimated_cost_rub is not None
            else None
        ),
        actual_cost_rub=(
            round(float(task.actual_cost_rub), 2)
            if task.actual_cost_rub is not None
            else None
        ),
        proof_photo_url=task.proof_photo_url,
        custom_fields=dict(task.custom_fields or {}),
        created_by=task.created_by,
        created_at=task.created_at,
    )


@router.get(
    "/verifications-risk",
    response_model=VerificationRiskResponse,
    summary="Контроль поверок 261-ФЗ и финансовый риск норматива ×1,5",
)
def get_verifications_risk(
    reference_date: date | None = None,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> VerificationRiskResponse:
    """Return meters due for verification <= 30 days or overdue with 0.5*avg_cost_6m risk."""
    ref_date = reference_date or date.today()
    cutoff_date = ref_date + timedelta(days=30)

    offices_stmt = _apply_office_scope_filter_on_offices(
        select(PostOffice), current_user
    )
    offices = db.scalars(offices_stmt).all()
    if not offices:
        return VerificationRiskResponse(total_risk_rub_month=0.0, items=[])

    offices_by_id = {o.id: o for o in offices}
    meters = db.scalars(
        select(Meter).where(
            Meter.post_office_id.in_(list(offices_by_id.keys())),
            Meter.is_active.is_(True),
            Meter.next_verification_date <= cutoff_date,
        )
    ).all()

    items: list[VerificationRiskItem] = []
    for meter in meters:
        office = offices_by_id[meter.post_office_id]
        days_left = (meter.next_verification_date - ref_date).days
        severity = "critical" if days_left < 0 else "warning"

        recent_readings = db.scalars(
            select(MeterReading)
            .where(MeterReading.meter_id == meter.id)
            .order_by(
                MeterReading.period_year.desc(),
                MeterReading.period_month.desc(),
            )
            .limit(6)
        ).all()
        costs = [float(r.cost_rub) for r in recent_readings if float(r.cost_rub) > 0]
        avg_cost_6m = statistics.mean(costs) if costs else 0.0
        risk_rub = round(0.5 * avg_cost_6m, 2)

        items.append(
            VerificationRiskItem(
                meter_id=meter.id,
                post_office_id=office.id,
                postal_code=office.postal_code,
                post_office_name=office.name,
                resource_type=meter.resource_type,
                serial_number=meter.serial_number,
                next_verification_date=meter.next_verification_date,
                days_left=days_left,
                severity=severity,  # type: ignore[arg-type]
                risk_rub_month=risk_rub,
            )
        )

    items.sort(key=lambda item: (item.days_left, item.meter_id))
    total_risk = round(sum(item.risk_rub_month for item in items), 2)
    return VerificationRiskResponse(
        total_risk_rub_month=total_risk,
        items=items,
    )


@router.get("", response_model=list[TaskOut], summary="Список работ и заявок")
def list_tasks(
    post_office_id: int | None = None,
    task_type_code: TaskTypeLiteral | None = None,
    task_status: TaskStatusLiteral | None = Query(default=None, alias="status"),
    date_from: date | None = None,
    date_to: date | None = None,
    contractor_name: str | None = None,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[TaskOut]:
    """List maintenance tasks filtered by office, type, status, dates, and contractor."""
    stmt = select(MaintenanceTask).order_by(
        MaintenanceTask.due_date.asc(), MaintenanceTask.id.asc()
    )
    stmt = _apply_task_scope_filter(stmt, current_user)

    if post_office_id is not None:
        stmt = stmt.where(MaintenanceTask.post_office_id == post_office_id)
    if task_type_code is not None:
        stmt = stmt.where(MaintenanceTask.task_type_code == task_type_code)
    if task_status is not None:
        stmt = stmt.where(MaintenanceTask.status == task_status)
    if date_from is not None:
        stmt = stmt.where(MaintenanceTask.due_date >= date_from)
    if date_to is not None:
        stmt = stmt.where(MaintenanceTask.due_date <= date_to)
    if contractor_name and contractor_name.strip():
        stmt = stmt.where(
            MaintenanceTask.contractor_name.ilike(f"%{contractor_name.strip()}%")
        )

    tasks = db.scalars(stmt).all()
    office_ids = {t.post_office_id for t in tasks}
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
    return [_serialize_task(t, offices_map.get(t.post_office_id)) for t in tasks]


@router.post(
    "",
    response_model=TaskOut,
    status_code=status.HTTP_201_CREATED,
    summary="Создать работу или заявку на ремонт",
)
def create_task(
    payload: TaskCreate,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> TaskOut:
    """Create a maintenance task or repair request (staff restricted to repair on own office)."""
    office = db.get(PostOffice, payload.post_office_id)
    if office is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Отделение не найдено",
        )
    verify_office_scope(current_user, office)

    if current_user.role in ("staff", "manager") and payload.task_type_code != "repair":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Сотрудник и руководитель ОПС могут создавать только заявки на ремонт (repair)",
        )

    if payload.meter_id is not None:
        meter = db.get(Meter, payload.meter_id)
        if meter is None or meter.post_office_id != office.id:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="Указанный прибор учёта не принадлежит выбранному отделению",
            )

    validated_cf = validate_custom_fields(
        db, "maintenance_task", payload.custom_fields, partial=False
    )

    task = MaintenanceTask(
        post_office_id=office.id,
        meter_id=payload.meter_id,
        task_type_code=payload.task_type_code,
        title=payload.title.strip(),
        description=payload.description,
        contractor_name=payload.contractor_name.strip()
        if payload.contractor_name
        else None,
        status=payload.status,
        due_date=payload.due_date,
        recurrence_rule=payload.recurrence_rule,
        estimated_cost_rub=(
            Decimal(str(round(payload.estimated_cost_rub, 2)))
            if payload.estimated_cost_rub is not None
            else None
        ),
        custom_fields=validated_cf,
        created_by=current_user.id,
    )
    db.add(task)
    db.flush()

    write_audit_log(
        db=db,
        user=current_user,
        action="create",
        entity_type="maintenance_task",
        entity_id=task.id,
        old_data=None,
        new_data={
            "post_office_id": task.post_office_id,
            "task_type_code": task.task_type_code,
            "title": task.title,
        },
        ip=request.client.host if request.client else None,
    )
    db.commit()
    db.refresh(task)
    return _serialize_task(task, office)


@router.patch("/{task_id}", response_model=TaskOut, summary="Обновить работу или закрыть выполнение")
def update_task(
    task_id: int,
    payload: TaskUpdate,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> TaskOut:
    """Update task status, completion time, actual cost, and custom fields with audit log."""
    task = db.get(MaintenanceTask, task_id)
    if task is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Задача не найдена",
        )
    office = db.get(PostOffice, task.post_office_id)
    assert office is not None
    verify_office_scope(current_user, office)

    updates = payload.model_dump(exclude_unset=True)
    old_data: dict[str, object] = {}
    new_data: dict[str, object] = {}

    was_done = task.status == "done"
    undoing_done = was_done and "status" in updates and updates["status"] != "done"
    if undoing_done:
        completed_at = task.completed_at
        if completed_at is None:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Отмена выполнения задачи возможна только в течение 15 минут после завершения",
            )
        completed_utc = (
            completed_at.replace(tzinfo=timezone.utc)
            if completed_at.tzinfo is None
            else completed_at.astimezone(timezone.utc)
        )
        if (datetime.now(timezone.utc) - completed_utc).total_seconds() > 900:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Отмена выполнения задачи возможна только в течение 15 минут после завершения",
            )

    if "custom_fields" in updates:
        raw_cf = updates.pop("custom_fields") or {}
        validated_partial = validate_custom_fields(
            db, "maintenance_task", raw_cf, partial=True
        )
        merged_cf = {**dict(task.custom_fields or {}), **validated_partial}
        if merged_cf != task.custom_fields:
            old_data["custom_fields"] = dict(task.custom_fields or {})
            new_data["custom_fields"] = merged_cf
            task.custom_fields = merged_cf

    for field_name, new_val in updates.items():
        if field_name in ("title", "contractor_name") and isinstance(new_val, str):
            new_val = new_val.strip()
        if field_name in ("estimated_cost_rub", "actual_cost_rub") and new_val is not None:
            new_val = Decimal(str(round(float(new_val), 2)))

        old_val = getattr(task, field_name)
        if old_val != new_val:
            old_data[field_name] = (
                str(old_val) if isinstance(old_val, (date, datetime, Decimal)) else old_val
            )
            new_data[field_name] = (
                str(new_val) if isinstance(new_val, (date, datetime, Decimal)) else new_val
            )
            setattr(task, field_name, new_val)

    if task.status == "done" and task.completed_at is None:
        completed_now = datetime.now(timezone.utc)
        task.completed_at = completed_now
        old_data.setdefault("completed_at", None)
        new_data["completed_at"] = completed_now.isoformat()
    elif undoing_done and "completed_at" not in updates and task.completed_at is not None:
        old_data.setdefault("completed_at", str(task.completed_at))
        task.completed_at = None
        new_data["completed_at"] = None

    if new_data:
        write_audit_log(
            db=db,
            user=current_user,
            action="update",
            entity_type="maintenance_task",
            entity_id=task.id,
            old_data=old_data,
            new_data=new_data,
            ip=request.client.host if request.client else None,
        )
    db.commit()
    db.refresh(task)
    return _serialize_task(task, office)


@router.post(
    "/{task_id}/proof-photo",
    response_model=TaskProofPhotoResponse,
    summary="Загрузить фото-подтверждение выполнения работы",
)
async def upload_task_proof_photo(
    task_id: int,
    request: Request,
    file: UploadFile = File(...),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> TaskProofPhotoResponse:
    """Validate MIME/size (<=5 MB) and attach proof photo to a maintenance task."""
    task = db.get(MaintenanceTask, task_id)
    if task is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Задача не найдена",
        )
    office = db.get(PostOffice, task.post_office_id)
    assert office is not None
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

    data = await file.read(MAX_PROOF_PHOTO_BYTES + 1)
    if len(data) == 0:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Загруженный файл пуст",
        )
    if len(data) > MAX_PROOF_PHOTO_BYTES:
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

    target_dir = Path(settings.UPLOADS_DIR) / "tasks"
    target_dir.mkdir(parents=True, exist_ok=True)
    filename = f"{uuid4().hex}{ext}"
    (target_dir / filename).write_bytes(data)

    url = f"/uploads/tasks/{filename}"
    old_url = task.proof_photo_url
    task.proof_photo_url = url

    write_audit_log(
        db=db,
        user=current_user,
        action="update",
        entity_type="maintenance_task",
        entity_id=task.id,
        old_data={"proof_photo_url": old_url},
        new_data={"proof_photo_url": url},
        ip=request.client.host if request.client else None,
    )
    db.commit()
    return TaskProofPhotoResponse(proof_photo_url=url)


@router.delete(
    "/{task_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Удалить задачу",
)
def delete_task(
    task_id: int,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> None:
    """Delete a maintenance task (admin/ops for network, regional within own region)."""
    if current_user.role in ("staff", "manager"):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Недостаточно прав для удаления задачи",
        )
    task = db.get(MaintenanceTask, task_id)
    if task is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Задача не найдена",
        )
    office = db.get(PostOffice, task.post_office_id)
    assert office is not None
    verify_office_scope(current_user, office)

    write_audit_log(
        db=db,
        user=current_user,
        action="delete",
        entity_type="maintenance_task",
        entity_id=task.id,
        old_data={"title": task.title, "post_office_id": task.post_office_id},
        new_data=None,
        ip=request.client.host if request.client else None,
    )
    db.delete(task)
    db.commit()
