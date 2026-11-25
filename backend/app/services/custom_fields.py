from collections.abc import Mapping
from datetime import date
from typing import Any

from fastapi import HTTPException, status
from sqlalchemy import Select, select
from sqlalchemy.orm import Session

from app.db.models.constructor import CustomFieldDefinition, DictionaryItem


def _coerce_typed_value(
    db: Session,
    definition: CustomFieldDefinition,
    raw_value: Any,
) -> Any:
    """Validate and normalize a single custom field value against its definition."""
    ftype = definition.field_type

    if ftype == "text":
        if not isinstance(raw_value, str):
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail=f"Поле «{definition.label}» ({definition.field_key}) должно быть строкой",
            )
        cleaned = raw_value.strip()
        if definition.is_required and not cleaned:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail=f"Обязательное поле «{definition.label}» не может быть пустым",
            )
        return cleaned

    if ftype == "number":
        if isinstance(raw_value, bool) or not isinstance(raw_value, (int, float)):
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail=f"Поле «{definition.label}» ({definition.field_key}) должно быть числом",
            )
        return raw_value

    if ftype == "boolean":
        if not isinstance(raw_value, bool):
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail=f"Поле «{definition.label}» ({definition.field_key}) должно иметь тип boolean",
            )
        return raw_value

    if ftype == "date":
        if isinstance(raw_value, date):
            return raw_value.isoformat()
        if not isinstance(raw_value, str):
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail=f"Поле «{definition.label}» ({definition.field_key}) должно быть датой YYYY-MM-DD",
            )
        try:
            parsed = date.fromisoformat(raw_value.strip())
        except ValueError as exc:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail=f"Некорректная дата в поле «{definition.label}»: ожидается формат YYYY-MM-DD",
            ) from exc
        return parsed.isoformat()

    if ftype == "dictionary":
        if not isinstance(raw_value, str) or not raw_value.strip():
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail=f"Поле «{definition.label}» ({definition.field_key}) должно содержать код из справочника",
            )
        code = raw_value.strip()
        item = db.scalar(
            select(DictionaryItem).where(
                DictionaryItem.dictionary_id == definition.dictionary_id,
                DictionaryItem.code == code,
                DictionaryItem.is_active.is_(True),
            )
        )
        if item is None:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail=f"Значение «{code}» не найдено в активном справочнике для поля «{definition.label}»",
            )
        return code

    raise HTTPException(
        status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
        detail=f"Неподдерживаемый тип поля: {ftype}",
    )


def validate_custom_fields(
    db: Session,
    entity_type: str,
    payload: dict[str, Any] | None,
    *,
    partial: bool = False,
) -> dict[str, Any]:
    """Validate and normalize custom_fields JSONB payload against active definitions."""
    data = payload or {}
    if not isinstance(data, dict):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="custom_fields должен быть объектом (словарём)",
        )

    definitions = db.scalars(
        select(CustomFieldDefinition).where(
            CustomFieldDefinition.entity_type == entity_type,
            CustomFieldDefinition.is_active.is_(True),
        )
    ).all()
    defs_by_key = {d.field_key: d for d in definitions}

    normalized: dict[str, Any] = {}
    for key, value in data.items():
        if key not in defs_by_key:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail=f"Неизвестное или неактивное пользовательское поле: {key}",
            )
        definition = defs_by_key[key]
        if value is None:
            if definition.is_required:
                raise HTTPException(
                    status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                    detail=f"Обязательное поле «{definition.label}» не заполнено",
                )
            normalized[key] = None
            continue
        normalized[key] = _coerce_typed_value(db, definition, value)

    if not partial:
        for definition in definitions:
            if definition.is_required and definition.field_key not in normalized:
                raise HTTPException(
                    status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                    detail=f"Обязательное поле «{definition.label}» не заполнено",
                )

    return normalized


def parse_custom_field_filters(
    db: Session,
    entity_type: str,
    query_params: Mapping[str, str],
) -> list[tuple[CustomFieldDefinition, Any]]:
    """Whitelist and parse cf_<field_key> query parameters against filterable definitions."""
    cf_params = {
        k[3:]: v
        for k, v in query_params.items()
        if k.startswith("cf_") and v is not None and v != ""
    }
    if not cf_params:
        return []

    allowed_defs = db.scalars(
        select(CustomFieldDefinition).where(
            CustomFieldDefinition.entity_type == entity_type,
            CustomFieldDefinition.is_active.is_(True),
            CustomFieldDefinition.is_filterable.is_(True),
        )
    ).all()
    defs_by_key = {d.field_key: d for d in allowed_defs}

    parsed_filters: list[tuple[CustomFieldDefinition, Any]] = []
    for field_key, raw_str in cf_params.items():
        definition = defs_by_key.get(field_key)
        if definition is None:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail=f"Фильтрация по полю «cf_{field_key}» не разрешена",
            )

        ftype = definition.field_type
        if ftype == "boolean":
            lowered = raw_str.strip().lower()
            if lowered in ("true", "1", "yes", "да"):
                typed_val: Any = True
            elif lowered in ("false", "0", "no", "нет"):
                typed_val = False
            else:
                raise HTTPException(
                    status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                    detail=f"Некорректное булево значение фильтра cf_{field_key}",
                )
        elif ftype == "number":
            try:
                num = float(raw_str.strip())
                typed_val = int(num) if num.is_integer() else num
            except ValueError as exc:
                raise HTTPException(
                    status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                    detail=f"Некорректное числовое значение фильтра cf_{field_key}",
                ) from exc
        elif ftype == "date":
            try:
                typed_val = date.fromisoformat(raw_str.strip()).isoformat()
            except ValueError as exc:
                raise HTTPException(
                    status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                    detail=f"Некорректная дата фильтра cf_{field_key}",
                ) from exc
        else:
            typed_val = raw_str.strip()

        parsed_filters.append((definition, typed_val))

    return parsed_filters


def apply_custom_field_filters(
    stmt: Select[Any],
    json_column: Any,
    filters: list[tuple[CustomFieldDefinition, Any]],
) -> Select[Any]:
    """Apply whitelisted JSON/JSONB filters to a SQLAlchemy Select using safe ORM expressions."""
    for definition, value in filters:
        key = definition.field_key
        if definition.field_type == "boolean":
            stmt = stmt.where(json_column[key].as_boolean() == bool(value))
        elif definition.field_type == "number":
            stmt = stmt.where(json_column[key].as_float() == float(value))
        else:
            stmt = stmt.where(json_column[key].as_string() == str(value))
    return stmt
