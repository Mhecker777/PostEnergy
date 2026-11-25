import base64
from pathlib import Path

from fastapi import HTTPException, UploadFile, status

from app.schemas.ai import OcrDetectedMeter, OcrPhotoResponse
from app.services.ai.provider import LLMProvider, get_llm_provider


MAX_OCR_IMAGE_BYTES = 5 * 1024 * 1024
ALLOWED_OCR_MIME_TYPES = {
    "image/jpeg": ".jpg",
    "image/png": ".png",
    "image/webp": ".webp",
}
ALLOWED_OCR_EXTENSIONS = {".jpg", ".jpeg", ".png", ".webp"}


def _is_valid_image_magic(content: bytes, ext: str) -> bool:
    if ext in (".jpg", ".jpeg"):
        return content.startswith(b"\xff\xd8\xff")
    if ext == ".png":
        return content.startswith(b"\x89PNG\r\n\x1a\n")
    if ext == ".webp":
        return len(content) >= 12 and content[:4] == b"RIFF" and content[8:12] == b"WEBP"
    return False


async def process_meter_ocr_photo(
    file: UploadFile,
    *,
    provider: LLMProvider | None = None,
) -> OcrPhotoResponse:
    """Validate uploaded meter photo and recognize reading via LLMProvider with fallback."""
    content_type = (file.content_type or "").lower()
    if content_type not in ALLOWED_OCR_MIME_TYPES:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Разрешены только фото счётчиков в формате JPEG, PNG или WebP",
        )

    orig_ext = Path(file.filename or "").suffix.lower()
    if orig_ext and orig_ext not in ALLOWED_OCR_EXTENSIONS:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Недопустимое расширение файла изображения",
        )

    data = await file.read(MAX_OCR_IMAGE_BYTES + 1)
    if len(data) == 0:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Загруженный файл пуст",
        )
    if len(data) > MAX_OCR_IMAGE_BYTES:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail="Размер фото превышает допустимый лимит 5 МБ",
        )

    ext = ALLOWED_OCR_MIME_TYPES[content_type]
    if not _is_valid_image_magic(data, ext):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Содержимое файла не соответствует формату изображения",
        )

    image_b64 = base64.b64encode(data).decode("ascii")
    active_provider = provider or get_llm_provider()
    ocr_res = active_provider.recognize_meter_image(image_b64, content_type)
    if (
        ocr_res.mode == "fallback"
        or ocr_res.confidence < 0.3
        or ocr_res.recognized_value <= 0.0
    ):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Не удалось распознать показания. Пожалуйста, загрузите четкое фото прибора учета.",
        )
    return OcrPhotoResponse(
        recognized_value=ocr_res.recognized_value,
        confidence=ocr_res.confidence,
        raw_text=ocr_res.raw_text,
        mode=ocr_res.mode,  # type: ignore[arg-type]
        meters=[
            OcrDetectedMeter(
                label=m.label,
                resource_type=m.resource_type,
                recognized_value=m.recognized_value,
                confidence=m.confidence,
                raw_text=m.raw_text,
            )
            for m in ocr_res.meters
        ],
    )
