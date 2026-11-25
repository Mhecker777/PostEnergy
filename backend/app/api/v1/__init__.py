from fastapi import APIRouter

from app.api.v1.auth import router as auth_router
from app.api.v1.constructor import router as constructor_router
from app.api.v1.health import router as health_router
from app.api.v1.tasks import router as tasks_router

api_v1_router = APIRouter()
api_v1_router.include_router(health_router, tags=["Health"])
api_v1_router.include_router(auth_router, prefix="/auth", tags=["Auth"])
api_v1_router.include_router(tasks_router, prefix="/tasks", tags=["Tasks"])
api_v1_router.include_router(
    constructor_router, prefix="/constructor", tags=["Constructor"]
)
