from datetime import datetime

from sqlalchemy import (
    Boolean,
    DateTime,
    ForeignKey,
    Integer,
    String,
    Text,
    UniqueConstraint,
    func,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base, JSONBCompat


class Dictionary(Base):
    """Configurable reference dictionary for no-code constructor."""

    __tablename__ = "dictionaries"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    code: Mapped[str] = mapped_column(String(64), unique=True, nullable=False, index=True)
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    is_system: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )

    items: Mapped[list["DictionaryItem"]] = relationship(
        "DictionaryItem", back_populates="dictionary", cascade="all, delete-orphan"
    )


class DictionaryItem(Base):
    """Item entry inside a constructor dictionary."""

    __tablename__ = "dictionary_items"
    __table_args__ = (
        UniqueConstraint(
            "dictionary_id",
            "code",
            name="uq_dictionary_items_dict_code",
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    dictionary_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("dictionaries.id", ondelete="CASCADE"), nullable=False
    )
    code: Mapped[str] = mapped_column(String(64), nullable=False)
    label: Mapped[str] = mapped_column(String(255), nullable=False)
    meta_json: Mapped[dict[str, object]] = mapped_column(
        JSONBCompat, default=dict, nullable=False
    )
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    sort_order: Mapped[int] = mapped_column(Integer, default=0, nullable=False)

    dictionary: Mapped["Dictionary"] = relationship("Dictionary", back_populates="items")


class CustomFieldDefinition(Base):
    """No-code custom field definition for post_office, equipment, or maintenance_task."""

    __tablename__ = "custom_field_definitions"
    __table_args__ = (
        UniqueConstraint(
            "entity_type",
            "field_key",
            name="uq_custom_field_entity_key",
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    entity_type: Mapped[str] = mapped_column(String(32), nullable=False)
    field_key: Mapped[str] = mapped_column(String(64), nullable=False)
    label: Mapped[str] = mapped_column(String(255), nullable=False)
    field_type: Mapped[str] = mapped_column(String(32), nullable=False)
    dictionary_id: Mapped[int | None] = mapped_column(
        Integer, ForeignKey("dictionaries.id", ondelete="SET NULL"), nullable=True
    )
    unit: Mapped[str | None] = mapped_column(String(32), nullable=True)
    is_required: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    is_filterable: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)

    dictionary: Mapped["Dictionary | None"] = relationship(
        "Dictionary", foreign_keys=[dictionary_id]
    )
