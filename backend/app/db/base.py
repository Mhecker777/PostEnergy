from sqlalchemy import JSON
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import DeclarativeBase


JSONBCompat = JSONB().with_variant(JSON(), "sqlite")


class Base(DeclarativeBase):
    """Base declarative class for all SQLAlchemy ORM models."""
