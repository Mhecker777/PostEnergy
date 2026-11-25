from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.core.audit import write_audit_log
from app.core.security import get_current_user, require_roles
from app.db.models.constructor import (
    CustomFieldDefinition,
    Dictionary,
    DictionaryItem,
)
from app.db.models.user import User
from app.db.session import get_db
from app.schemas.constructor import (
    CustomFieldDefCreate,
    CustomFieldDefOut,
    CustomFieldDefUpdate,
    DictionaryCreate,
    DictionaryItemCreate,
    DictionaryItemOut,
    DictionaryItemUpdate,
    DictionaryOut,
    EntityTypeLiteral,
)

router = APIRouter()


@router.get(
    "/dictionaries",
    response_model=list[DictionaryOut],
    summary="Список справочников конструктора",
)
def list_dictionaries(
    _: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[DictionaryOut]:
    """Return all dictionaries with their items."""
    dictionaries = db.scalars(
        select(Dictionary)
        .options(selectinload(Dictionary.items))
        .order_by(Dictionary.id.asc())
    ).all()
    for dictionary in dictionaries:
        dictionary.items.sort(key=lambda item: (item.sort_order, item.id))
    return [DictionaryOut.model_validate(d) for d in dictionaries]


@router.post(
    "/dictionaries",
    response_model=DictionaryOut,
    status_code=status.HTTP_201_CREATED,
    summary="Создать новый справочник",
)
def create_dictionary(
    payload: DictionaryCreate,
    request: Request,
    current_user: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
) -> DictionaryOut:
    """Create a custom dictionary (admin only)."""
    existing = db.scalar(select(Dictionary).where(Dictionary.code == payload.code))
    if existing is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Справочник с кодом «{payload.code}» уже существует",
        )

    dictionary = Dictionary(
        code=payload.code,
        name=payload.name.strip(),
        description=payload.description,
        is_system=False,
    )
    db.add(dictionary)
    db.flush()

    write_audit_log(
        db=db,
        user=current_user,
        action="create",
        entity_type="dictionary",
        entity_id=dictionary.id,
        old_data=None,
        new_data={"code": dictionary.code, "name": dictionary.name},
        ip=request.client.host if request.client else None,
    )
    db.commit()
    db.refresh(dictionary)
    return DictionaryOut.model_validate(dictionary)


@router.post(
    "/dictionaries/{dictionary_id}/items",
    response_model=DictionaryItemOut,
    status_code=status.HTTP_201_CREATED,
    summary="Добавить элемент в справочник",
)
def create_dictionary_item(
    dictionary_id: int,
    payload: DictionaryItemCreate,
    request: Request,
    current_user: User = Depends(require_roles("admin", "ops")),
    db: Session = Depends(get_db),
) -> DictionaryItemOut:
    """Add an item to an existing dictionary (admin or ops)."""
    dictionary = db.get(Dictionary, dictionary_id)
    if dictionary is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Справочник не найден",
        )

    duplicate = db.scalar(
        select(DictionaryItem).where(
            DictionaryItem.dictionary_id == dictionary_id,
            DictionaryItem.code == payload.code,
        )
    )
    if duplicate is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Элемент с кодом «{payload.code}» уже существует в этом справочнике",
        )

    item = DictionaryItem(
        dictionary_id=dictionary_id,
        code=payload.code,
        label=payload.label.strip(),
        meta_json=payload.meta_json,
        is_active=True,
        sort_order=payload.sort_order,
    )
    db.add(item)
    db.flush()

    write_audit_log(
        db=db,
        user=current_user,
        action="create",
        entity_type="dictionary_item",
        entity_id=item.id,
        old_data=None,
        new_data={
            "dictionary_id": dictionary_id,
            "code": item.code,
            "label": item.label,
        },
        ip=request.client.host if request.client else None,
    )
    db.commit()
    db.refresh(item)
    return DictionaryItemOut.model_validate(item)


@router.patch(
    "/dictionaries/items/{item_id}",
    response_model=DictionaryItemOut,
    summary="Обновить или архивировать элемент справочника",
)
def update_dictionary_item(
    item_id: int,
    payload: DictionaryItemUpdate,
    request: Request,
    current_user: User = Depends(require_roles("admin", "ops")),
    db: Session = Depends(get_db),
) -> DictionaryItemOut:
    """Update or archive a dictionary item (admin or ops)."""
    item = db.get(DictionaryItem, item_id)
    if item is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Элемент справочника не найден",
        )

    updates = payload.model_dump(exclude_unset=True)
    old_data: dict[str, object] = {}
    new_data: dict[str, object] = {}
    for field_name, new_val in updates.items():
        if field_name == "label" and isinstance(new_val, str):
            new_val = new_val.strip()
        old_val = getattr(item, field_name)
        if old_val != new_val:
            old_data[field_name] = old_val
            new_data[field_name] = new_val
            setattr(item, field_name, new_val)

    if new_data:
        write_audit_log(
            db=db,
            user=current_user,
            action="update",
            entity_type="dictionary_item",
            entity_id=item.id,
            old_data=old_data,
            new_data=new_data,
            ip=request.client.host if request.client else None,
        )
    db.commit()
    db.refresh(item)
    return DictionaryItemOut.model_validate(item)


@router.get(
    "/fields",
    response_model=list[CustomFieldDefOut],
    summary="Список пользовательских полей конструктора",
)
def list_custom_fields(
    entity_type: EntityTypeLiteral | None = None,
    include_inactive: bool = False,
    _: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[CustomFieldDefOut]:
    """List custom field definitions, optionally filtered by entity_type."""
    stmt = select(CustomFieldDefinition).order_by(CustomFieldDefinition.id.asc())
    if entity_type is not None:
        stmt = stmt.where(CustomFieldDefinition.entity_type == entity_type)
    if not include_inactive:
        stmt = stmt.where(CustomFieldDefinition.is_active.is_(True))
    fields = db.scalars(stmt).all()
    return [CustomFieldDefOut.model_validate(f) for f in fields]


@router.post(
    "/fields",
    response_model=CustomFieldDefOut,
    status_code=status.HTTP_201_CREATED,
    summary="Создать пользовательское поле без миграций",
)
def create_custom_field(
    payload: CustomFieldDefCreate,
    request: Request,
    current_user: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
) -> CustomFieldDefOut:
    """Create a custom field definition for post_office, equipment, or maintenance_task (admin only)."""
    existing = db.scalar(
        select(CustomFieldDefinition).where(
            CustomFieldDefinition.entity_type == payload.entity_type,
            CustomFieldDefinition.field_key == payload.field_key,
        )
    )
    if existing is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Поле «{payload.field_key}» для сущности «{payload.entity_type}» уже существует",
        )

    if payload.field_type == "dictionary":
        if payload.dictionary_id is None:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="Для поля типа dictionary необходимо указать dictionary_id",
            )
        if db.get(Dictionary, payload.dictionary_id) is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Указанный справочник не найден",
            )

    field_def = CustomFieldDefinition(
        entity_type=payload.entity_type,
        field_key=payload.field_key,
        label=payload.label.strip(),
        field_type=payload.field_type,
        dictionary_id=payload.dictionary_id,
        unit=payload.unit,
        is_required=payload.is_required,
        is_filterable=payload.is_filterable,
        is_active=True,
    )
    db.add(field_def)
    db.flush()

    write_audit_log(
        db=db,
        user=current_user,
        action="create",
        entity_type="custom_field_definition",
        entity_id=field_def.id,
        old_data=None,
        new_data={
            "entity_type": field_def.entity_type,
            "field_key": field_def.field_key,
            "field_type": field_def.field_type,
        },
        ip=request.client.host if request.client else None,
    )
    db.commit()
    db.refresh(field_def)
    return CustomFieldDefOut.model_validate(field_def)


@router.patch(
    "/fields/{field_id}",
    response_model=CustomFieldDefOut,
    summary="Изменить или деактивировать пользовательское поле",
)
def update_custom_field(
    field_id: int,
    payload: CustomFieldDefUpdate,
    request: Request,
    current_user: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
) -> CustomFieldDefOut:
    """Update or deactivate a custom field definition (admin only)."""
    field_def = db.get(CustomFieldDefinition, field_id)
    if field_def is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Пользовательское поле не найдено",
        )

    updates = payload.model_dump(exclude_unset=True)
    if "dictionary_id" in updates and updates["dictionary_id"] is not None:
        if db.get(Dictionary, updates["dictionary_id"]) is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Указанный справочник не найден",
            )

    old_data: dict[str, object] = {}
    new_data: dict[str, object] = {}
    for field_name, new_val in updates.items():
        if field_name == "label" and isinstance(new_val, str):
            new_val = new_val.strip()
        old_val = getattr(field_def, field_name)
        if old_val != new_val:
            old_data[field_name] = old_val
            new_data[field_name] = new_val
            setattr(field_def, field_name, new_val)

    if new_data:
        write_audit_log(
            db=db,
            user=current_user,
            action="update",
            entity_type="custom_field_definition",
            entity_id=field_def.id,
            old_data=old_data,
            new_data=new_data,
            ip=request.client.host if request.client else None,
        )
    db.commit()
    db.refresh(field_def)
    return CustomFieldDefOut.model_validate(field_def)
