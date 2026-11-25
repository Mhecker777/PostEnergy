from fastapi import APIRouter
import psycopg2
from pydantic import BaseModel

from app.core.config import settings

router = APIRouter()


class HealthResponse(BaseModel):
    """Health check response schema."""

    status: str
    db: str
    ai_provider: str
    version: str


def _check_db_connection() -> str:
    """Perform a lightweight database connectivity check without failing startup."""
    dsn = settings.DATABASE_URL.replace("postgresql+psycopg2://", "postgresql://", 1)
    if not dsn.startswith("postgresql://"):
        return "configured"
    try:
        conn = psycopg2.connect(dsn, connect_timeout=1)
        try:
            with conn.cursor() as cursor:
                cursor.execute("SELECT 1")
                cursor.fetchone()
        finally:
            conn.close()
        return "ok"
    except Exception:
        return "unavailable"


@router.get("/health", response_model=HealthResponse, summary="Проверка состояния сервиса")
def health_check() -> HealthResponse:
    """Return service health, database connectivity status, and active AI provider."""
    return HealthResponse(
        status="ok",
        db=_check_db_connection(),
        ai_provider=settings.AI_PROVIDER,
        version=settings.APP_VERSION,
    )
