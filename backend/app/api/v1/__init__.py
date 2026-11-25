from fastapi import APIRouter

from app.api.v1.admin import router as admin_router
from app.api.v1.ai import ai_router, ocr_router
from app.api.v1.analytics import router as analytics_router
from app.api.v1.auth import router as auth_router
from app.api.v1.constructor import router as constructor_router
from app.api.v1.export import router as export_router
from app.api.v1.health import router as health_router
from app.api.v1.integrations_1c import router as integrations_1c_router
from app.api.v1.map import router as map_router
from app.api.v1.offices import router as offices_router
from app.api.v1.readings import office_meters_router, readings_router
from app.api.v1.tasks import router as tasks_router

api_v1_router = APIRouter()
api_v1_router.include_router(health_router, tags=["Health"])
api_v1_router.include_router(auth_router, prefix="/auth", tags=["Auth"])
api_v1_router.include_router(offices_router, prefix="/offices", tags=["Offices"])
api_v1_router.include_router(office_meters_router, prefix="/offices", tags=["Meters"])
api_v1_router.include_router(map_router, prefix="/map", tags=["Map"])
api_v1_router.include_router(tasks_router, prefix="/tasks", tags=["Tasks"])
api_v1_router.include_router(readings_router, prefix="/readings", tags=["Readings"])
api_v1_router.include_router(
    constructor_router, prefix="/constructor", tags=["Constructor"]
)
api_v1_router.include_router(
    analytics_router, prefix="/analytics", tags=["Analytics"]
)
api_v1_router.include_router(ai_router, prefix="/ai", tags=["AI"])
api_v1_router.include_router(ocr_router, prefix="/readings", tags=["Readings OCR"])
api_v1_router.include_router(export_router, prefix="/export", tags=["Export"])
api_v1_router.include_router(
    integrations_1c_router, prefix="/integrations/1c", tags=["1C Integration"]
)
api_v1_router.include_router(admin_router, prefix="/admin", tags=["Admin"])
