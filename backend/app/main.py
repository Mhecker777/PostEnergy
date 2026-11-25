from pathlib import Path

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles

from app.api.v1 import api_v1_router
from app.core.config import settings


def create_app() -> FastAPI:
    """Create and configure the FastAPI application instance."""
    application = FastAPI(
        title=settings.APP_NAME,
        version=settings.APP_VERSION,
        docs_url="/api/docs",
        openapi_url="/api/openapi.json",
        redoc_url="/api/redoc",
    )

    application.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins_list,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    uploads_path = Path(settings.UPLOADS_DIR)
    uploads_path.mkdir(parents=True, exist_ok=True)
    (uploads_path / "offices").mkdir(parents=True, exist_ok=True)
    (uploads_path / "tasks").mkdir(parents=True, exist_ok=True)

    application.mount(
        "/uploads",
        StaticFiles(directory=str(uploads_path)),
        name="uploads",
    )

    application.include_router(api_v1_router, prefix=settings.API_V1_PREFIX)
    return application


app = create_app()
