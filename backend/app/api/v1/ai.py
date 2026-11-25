from fastapi import APIRouter, Depends, File, Request, UploadFile
from sqlalchemy.orm import Session

from app.core.security import get_current_user
from app.db.models.user import User
from app.db.session import get_db
from app.schemas.ai import AiChatRequest, AiChatResponse, OcrPhotoResponse
from app.services.ai.context_builder import handle_ai_chat
from app.services.ai.ocr_service import process_meter_ocr_photo

ai_router = APIRouter()
ocr_router = APIRouter()


@ai_router.post(
    "/chat",
    response_model=AiChatResponse,
    summary="Контекстный ИИ-ассистент энергоаудитора",
)
def ai_chat(
    payload: AiChatRequest,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> AiChatResponse:
    """Answer user questions grounded in live DB context and knowledge base cards."""
    rate_key = f"user:{current_user.id}:{request.client.host if request.client else 'unknown'}"
    return handle_ai_chat(db, current_user, payload, rate_limit_key=rate_key)


@ocr_router.post(
    "/ocr-photo",
    response_model=OcrPhotoResponse,
    summary="Распознать показания счётчика по фото (ИИ OCR)",
)
async def ocr_meter_photo(
    file: UploadFile = File(...),
    _: User = Depends(get_current_user),
) -> OcrPhotoResponse:
    """Extract numeric meter reading from an uploaded meter photo."""
    return await process_meter_ocr_photo(file)
