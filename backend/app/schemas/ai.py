from typing import Any, Literal

from pydantic import BaseModel, Field


class ChatHistoryItem(BaseModel):
    role: Literal["user", "assistant"]
    content: str


class ScreenContextIn(BaseModel):
    page: str = "dashboard"
    office_id: int | None = None
    region_id: int | None = None
    filters: dict[str, Any] = Field(default_factory=dict)
    period: str | None = "2026-11"


class AiChatRequest(BaseModel):
    message: str = Field(..., min_length=1, max_length=2000)
    history: list[ChatHistoryItem] = Field(default_factory=list)
    screen_context: ScreenContextIn = Field(default_factory=ScreenContextIn)


class AiChatResponse(BaseModel):
    answer_md: str
    context_label: str
    sources: list[str]
    quick_prompts: list[str]
    mode: Literal["llm", "fallback"]


class OcrDetectedMeter(BaseModel):
    label: str
    resource_type: str = "water"
    recognized_value: float
    confidence: float
    raw_text: str


class OcrPhotoResponse(BaseModel):
    recognized_value: float
    confidence: float
    raw_text: str
    mode: Literal["llm", "fallback"]
    meters: list[OcrDetectedMeter] = Field(default_factory=list)
