from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator
import re


EntityTypeLiteral = Literal["post_office", "equipment", "maintenance_task"]
FieldTypeLiteral = Literal["text", "number", "date", "boolean", "dictionary"]

KEY_PATTERN = re.compile(r"^[a-z][a-z0-9_]{1,62}$")


def _validate_snake_key(value: str) -> str:
    cleaned = value.strip()
    if not KEY_PATTERN.match(cleaned):
        raise ValueError(
            "Код/ключ должен начинаться с латинской буквы в нижнем регистре и содержать только [a-z0-9_]"
        )
    return cleaned


class DictionaryItemCreate(BaseModel):
    code: str = Field(..., min_length=2, max_length=64)
    label: str = Field(..., min_length=1, max_length=255)
    meta_json: dict[str, Any] = Field(default_factory=dict)
    sort_order: int = 0

    @field_validator("code")
    @classmethod
    def check_code(cls, value: str) -> str:
        return _validate_snake_key(value)


class DictionaryItemUpdate(BaseModel):
    label: str | None = Field(default=None, min_length=1, max_length=255)
    meta_json: dict[str, Any] | None = None
    is_active: bool | None = None
    sort_order: int | None = None


class DictionaryItemOut(BaseModel):
    id: int
    dictionary_id: int
    code: str
    label: str
    meta_json: dict[str, Any]
    is_active: bool
    sort_order: int

    model_config = ConfigDict(from_attributes=True)


class DictionaryCreate(BaseModel):
    code: str = Field(..., min_length=2, max_length=64)
    name: str = Field(..., min_length=1, max_length=255)
    description: str | None = None

    @field_validator("code")
    @classmethod
    def check_code(cls, value: str) -> str:
        return _validate_snake_key(value)


class DictionaryOut(BaseModel):
    id: int
    code: str
    name: str
    description: str | None
    is_system: bool
    created_at: datetime
    items: list[DictionaryItemOut] = Field(default_factory=list)

    model_config = ConfigDict(from_attributes=True)


class CustomFieldDefCreate(BaseModel):
    entity_type: EntityTypeLiteral
    field_key: str = Field(..., min_length=2, max_length=64)
    label: str = Field(..., min_length=1, max_length=255)
    field_type: FieldTypeLiteral
    dictionary_id: int | None = None
    unit: str | None = Field(default=None, max_length=32)
    is_required: bool = False
    is_filterable: bool = False

    @field_validator("field_key")
    @classmethod
    def check_field_key(cls, value: str) -> str:
        return _validate_snake_key(value)


class CustomFieldDefUpdate(BaseModel):
    label: str | None = Field(default=None, min_length=1, max_length=255)
    dictionary_id: int | None = None
    unit: str | None = Field(default=None, max_length=32)
    is_required: bool | None = None
    is_filterable: bool | None = None
    is_active: bool | None = None


class CustomFieldDefOut(BaseModel):
    id: int
    entity_type: str
    field_key: str
    label: str
    field_type: str
    dictionary_id: int | None
    unit: str | None
    is_required: bool
    is_filterable: bool
    is_active: bool

    model_config = ConfigDict(from_attributes=True)
