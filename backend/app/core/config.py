from functools import lru_cache
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict


BACKEND_ROOT = Path(__file__).resolve().parents[2]


class Settings(BaseSettings):
    """Application settings loaded from environment variables with safe defaults."""

    APP_NAME: str = "Энергоэффективность отделений почтовой связи"
    APP_VERSION: str = "0.1.0"
    APP_ENV: str = "development"
    API_V1_PREFIX: str = "/api/v1"

    DATABASE_URL: str = (
        "postgresql+psycopg2://post_energy:post_energy_dev@localhost:5432/post_energy"
    )

    JWT_SECRET_KEY: str = "dev-insecure-change-me-in-production"
    JWT_ALGORITHM: str = "HS256"
    JWT_EXPIRE_MINUTES: int = 1440
    DEMO_MODE: bool = True

    AI_PROVIDER: str = "plusvibe"
    AI_MODEL: str = "deepseek-v4.1-flash"
    PLUSVIBE_BASE_URL: str = ""
    PLUSVIBE_API_KEY: str = ""
    GIGACHAT_CLIENT_ID: str = ""
    GIGACHAT_CLIENT_SECRET: str = ""
    GIGACHAT_SCOPE: str = "GIGACHAT_API_PERS"

    API_1C_TOKEN: str = "dev-1c-token-change-me"

    UPLOADS_DIR: str = str(BACKEND_ROOT / "uploads")
    CORS_ORIGINS: str = "http://localhost:8080,http://localhost:5173"

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    @property
    def cors_origins_list(self) -> list[str]:
        """Return parsed list of allowed CORS origins."""
        return [origin.strip() for origin in self.CORS_ORIGINS.split(",") if origin.strip()]


@lru_cache
def get_settings() -> Settings:
    """Return cached application settings instance."""
    return Settings()


settings = get_settings()
