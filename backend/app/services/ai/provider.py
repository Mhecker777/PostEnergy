from abc import ABC, abstractmethod
from dataclasses import dataclass
import json
import re
from typing import Any
from uuid import uuid4

import httpx

from app.core.config import settings


LLM_TIMEOUT_SECONDS = 15.0
LLM_MAX_TOKENS = 2000
OCR_VISION_TIMEOUT_SECONDS = 30.0
OCR_MAX_TOKENS = 1500


@dataclass(frozen=True)
class LLMChatResult:
    """Result returned by an LLMProvider chat call."""

    answer_md: str
    mode: str  # "llm" | "fallback"


@dataclass(frozen=True)
class DetectedMeterResult:
    """Single meter reading detected on a photo (e.g. cold or hot water)."""

    label: str
    resource_type: str
    recognized_value: float
    confidence: float
    raw_text: str


@dataclass(frozen=True)
class OcrResult:
    """Result returned by an LLMProvider vision OCR call."""

    recognized_value: float
    confidence: float
    raw_text: str
    mode: str  # "llm" | "fallback"
    meters: tuple[DetectedMeterResult, ...] = ()


class LLMProvider(ABC):
    """Abstract interface for AI chat and vision OCR providers."""

    @abstractmethod
    def generate_chat(
        self,
        system_prompt: str,
        user_message: str,
        history: list[dict[str, str]],
        facts: dict[str, Any],
        kb_cards: list[dict[str, Any]],
    ) -> LLMChatResult:
        """Generate a contextual Russian Markdown answer grounded in facts and KB cards."""

    @abstractmethod
    def recognize_meter_image(
        self,
        image_base64: str,
        mime_type: str,
    ) -> OcrResult:
        """Recognize cumulative meter digits from a base64-encoded image."""


def _is_configured_secret(value: str | None) -> bool:
    if not value:
        return False
    cleaned = value.strip()
    return bool(cleaned) and not cleaned.startswith("CHANGE_ME")


class DeterministicFallbackProvider(LLMProvider):
    """Guaranteed offline/autonomous provider built from live DB facts and KB cards."""

    def generate_chat(
        self,
        system_prompt: str,
        user_message: str,
        history: list[dict[str, str]],
        facts: dict[str, Any],
        kb_cards: list[dict[str, Any]],
    ) -> LLMChatResult:
        del system_prompt, history
        lines: list[str] = ["**Автономный разбор по данным системы**", ""]

        scope_title = str(facts.get("scope_title") or "Сеть ОПС")
        lines.append(f"**Объект анализа:** {scope_title}")

        # Office-level facts
        if "postal_code" in facts:
            lines.append(
                f"- Площадь: **{facts.get('area_m2')} м²**, отопление: **{facts.get('heating_type_ru')}**, "
                f"расходы за период: **{facts.get('cost_rub_month', 0):,.0f} ₽/мес**".replace(",", " ")
            )
            if facts.get("gsop_note"):
                lines.append(f"- ГСОП: {facts['gsop_note']}")

            anomalies = facts.get("anomalies") or []
            if anomalies:
                lines.append("")
                lines.append("**Выявленные отклонения и риски:**")
                for anom in anomalies[:4]:
                    overpay = float(anom.get("overpay_rub_month", 0))
                    lines.append(
                        f"- **{anom.get('title')}** ({anom.get('severity_ru')}, "
                        f"+{anom.get('deviation_pct', 0):.1f}%): переплата/риск "
                        f"**{overpay:,.0f} ₽/мес** — {anom.get('explanation')}".replace(",", " ")
                    )
            else:
                lines.append("- Критичных аномалий за текущий период не зафиксировано.")

            recs = facts.get("recommendations") or []
            if recs:
                lines.append("")
                lines.append("**Приоритетные меры (ROI):**")
                for rec in recs[:3]:
                    saving_y = float(rec.get("saving_rub_year", 0))
                    capex = float(rec.get("capex_rub", 0))
                    payback = rec.get("payback_months")
                    payback_txt = f", окупаемость ~{payback} мес." if payback else ""
                    lines.append(
                        f"- **{rec.get('title')}** — экономия **{saving_y:,.0f} ₽/год**, "
                        f"CAPEX **{capex:,.0f} ₽**{payback_txt}".replace(",", " ")
                    )
        else:
            # Network / regional facts
            lines.append(
                f"- Охвачено отделений: **{facts.get('offices_count', 0)}**, "
                f"расходы за период: **{facts.get('total_cost_rub', 0):,.0f} ₽**".replace(",", " ")
            )
            lines.append(
                f"- Открытых аномалий: **{facts.get('open_anomalies', 0)}** "
                f"(алертов ИБ/аварий: **{facts.get('safety_alerts', 0)}**), "
                f"потенциал экономии: **{facts.get('potential_saving_rub_year', 0):,.0f} ₽/год**".replace(",", " ")
            )
            top_problems = facts.get("top_problem_offices") or []
            if top_problems:
                lines.append("")
                lines.append("**Приоритетные проблемные ОПС:**")
                for item in top_problems[:3]:
                    lines.append(
                        f"- ОПС №{item['postal_code']} ({item['name']}): аномалий {item['open_anomalies']}, "
                        f"потенциал {item['potential_saving_rub_month']:,.0f} ₽/мес".replace(",", " ")
                    )

        if kb_cards:
            lines.append("")
            lines.append("**Релевантные нормы и меры (база знаний):**")
            for card in kb_cards[:3]:
                lines.append(
                    f"- **{card['title']}** ({card.get('saving_pct', '')}): {card.get('summary')}"
                )

        if user_message.strip():
            lines.append("")
            lines.append(
                f"_Запрос учтён («{user_message.strip()[:120]}»). Режим: автономный расчёт без внешнего LLM._"
            )

        return LLMChatResult(answer_md="\n".join(lines), mode="fallback")

    def recognize_meter_image(
        self,
        image_base64: str,
        mime_type: str,
    ) -> OcrResult:
        del image_base64, mime_type
        return OcrResult(
            recognized_value=0.0,
            confidence=0.0,
            raw_text="Автономный режим OCR: подключите PLUSVIBE_API_KEY или введите показание вручную",
            mode="fallback",
        )


class PlusVibeProvider(LLMProvider):
    """OpenAI-compatible httpx client for PlusVibe DeepSeek / Qwen models."""

    def __init__(self, fallback: DeterministicFallbackProvider | None = None) -> None:
        self._fallback = fallback or DeterministicFallbackProvider()

    def _is_ready(self) -> bool:
        return _is_configured_secret(settings.PLUSVIBE_API_KEY) and bool(
            settings.PLUSVIBE_BASE_URL.strip()
        )

    def generate_chat(
        self,
        system_prompt: str,
        user_message: str,
        history: list[dict[str, str]],
        facts: dict[str, Any],
        kb_cards: list[dict[str, Any]],
    ) -> LLMChatResult:
        if not self._is_ready():
            return self._fallback.generate_chat(
                system_prompt, user_message, history, facts, kb_cards
            )

        url = f"{settings.PLUSVIBE_BASE_URL.rstrip('/')}/chat/completions"
        messages: list[dict[str, Any]] = [{"role": "system", "content": system_prompt}]
        for item in history[-6:]:
            messages.append({"role": item["role"], "content": item["content"]})

        context_block = json.dumps(
            {
                "facts_from_db": facts,
                "knowledge_base": [
                    {
                        "title": c["title"],
                        "source": c["source_label"],
                        "saving": c["saving_pct"],
                        "summary": c["summary"],
                        "steps": c.get("steps", []),
                    }
                    for c in kb_cards
                ],
            },
            ensure_ascii=False,
        )
        messages.append(
            {
                "role": "user",
                "content": f"Контекст и факты БД:\n{context_block}\n\nВопрос пользователя: {user_message}",
            }
        )

        try:
            with httpx.Client(timeout=LLM_TIMEOUT_SECONDS) as client:
                resp = client.post(
                    url,
                    headers={
                        "Authorization": f"Bearer {settings.PLUSVIBE_API_KEY}",
                        "Content-Type": "application/json",
                    },
                    json={
                        "model": settings.AI_MODEL,
                        "messages": messages,
                        "max_tokens": LLM_MAX_TOKENS,
                        "temperature": 0.2,
                    },
                )
                resp.raise_for_status()
                payload = resp.json()
                content = payload["choices"][0]["message"]["content"]
                if not isinstance(content, str) or not content.strip():
                    raise ValueError("Empty LLM response")
                return LLMChatResult(answer_md=content.strip(), mode="llm")
        except Exception:
            return self._fallback.generate_chat(
                system_prompt, user_message, history, facts, kb_cards
            )

    def recognize_meter_image(
        self,
        image_base64: str,
        mime_type: str,
    ) -> OcrResult:
        if not self._is_ready():
            return self._fallback.recognize_meter_image(image_base64, mime_type)

        url = f"{settings.PLUSVIBE_BASE_URL.rstrip('/')}/chat/completions"
        prompt = (
            "Прочитай текущие показания со шкалы прибора учёта на фото (учитывай целую часть и дробную после запятой/красные цифры). "
            "Если на фото два счётчика (например, синий — холодная вода, красный — горячая вода), "
            "распознай оба и верни их в массиве meters, а основное показание укажи в recognized_value. "
            'Ответь строго JSON без markdown вида: '
            '{"recognized_value": 154.25, "confidence": 0.92, "raw_text": "00154.25", '
            '"meters": [{"label": "Холодная вода", "resource_type": "water", "recognized_value": 154.25, "confidence": 0.92, "raw_text": "00154.25"}]}.'
        )
        try:
            with httpx.Client(timeout=OCR_VISION_TIMEOUT_SECONDS) as client:
                resp = client.post(
                    url,
                    headers={
                        "Authorization": f"Bearer {settings.PLUSVIBE_API_KEY}",
                        "Content-Type": "application/json",
                    },
                    json={
                        "model": settings.AI_MODEL,
                        "max_tokens": OCR_MAX_TOKENS,
                        "temperature": 0.0,
                        "messages": [
                            {
                                "role": "user",
                                "content": [
                                    {"type": "text", "text": prompt},
                                    {
                                        "type": "image_url",
                                        "image_url": {
                                            "url": f"data:{mime_type};base64,{image_base64}"
                                        },
                                    },
                                ],
                            }
                        ],
                    },
                )
                resp.raise_for_status()
                message = resp.json()["choices"][0]["message"]
                raw_content = str(message.get("content") or "").strip()
                if raw_content:
                    return _parse_ocr_json(raw_content)
                reasoning_content = str(message.get("reasoning_content") or "").strip()
                if reasoning_content:
                    return _parse_ocr_json(reasoning_content)
                raise ValueError("Empty OCR vision response")
        except Exception:
            return self._fallback.recognize_meter_image(image_base64, mime_type)


class GigaChatProvider(LLMProvider):
    """Adapter for Sber GigaChat OAuth + Chat Completions API."""

    OAUTH_URL = "https://ngw.devices.sberbank.ru:9443/api/v2/oauth"
    API_URL = "https://gigachat.devices.sberbank.ru/api/v1/chat/completions"

    def __init__(self, fallback: DeterministicFallbackProvider | None = None) -> None:
        self._fallback = fallback or DeterministicFallbackProvider()

    def _is_ready(self) -> bool:
        return _is_configured_secret(settings.GIGACHAT_CLIENT_SECRET)

    def _fetch_access_token(self, client: httpx.Client) -> str:
        resp = client.post(
            self.OAUTH_URL,
            headers={
                "RqUID": str(uuid4()),
                "Authorization": f"Basic {settings.GIGACHAT_CLIENT_SECRET}",
                "Content-Type": "application/x-www-form-urlencoded",
            },
            data={"scope": settings.GIGACHAT_SCOPE},
        )
        resp.raise_for_status()
        return str(resp.json()["access_token"])

    def generate_chat(
        self,
        system_prompt: str,
        user_message: str,
        history: list[dict[str, str]],
        facts: dict[str, Any],
        kb_cards: list[dict[str, Any]],
    ) -> LLMChatResult:
        if not self._is_ready():
            return self._fallback.generate_chat(
                system_prompt, user_message, history, facts, kb_cards
            )

        try:
            with httpx.Client(timeout=LLM_TIMEOUT_SECONDS) as client:
                token = self._fetch_access_token(client)
                context_block = json.dumps(
                    {"facts": facts, "kb": kb_cards}, ensure_ascii=False
                )
                messages: list[dict[str, str]] = [
                    {"role": "system", "content": system_prompt},
                    *[
                        {"role": item["role"], "content": item["content"]}
                        for item in history[-6:]
                    ],
                    {
                        "role": "user",
                        "content": f"Контекст:\n{context_block}\n\nВопрос: {user_message}",
                    },
                ]
                resp = client.post(
                    self.API_URL,
                    headers={"Authorization": f"Bearer {token}"},
                    json={
                        "model": "GigaChat",
                        "messages": messages,
                        "max_tokens": LLM_MAX_TOKENS,
                        "temperature": 0.2,
                    },
                )
                resp.raise_for_status()
                content = resp.json()["choices"][0]["message"]["content"]
                return LLMChatResult(answer_md=str(content).strip(), mode="llm")
        except Exception:
            return self._fallback.generate_chat(
                system_prompt, user_message, history, facts, kb_cards
            )

    def recognize_meter_image(
        self,
        image_base64: str,
        mime_type: str,
    ) -> OcrResult:
        return self._fallback.recognize_meter_image(image_base64, mime_type)


def _parse_ocr_json(raw_content: str) -> OcrResult:
    cleaned = raw_content.strip()
    json_match = re.search(r"\{.*\}", cleaned, re.DOTALL)
    if json_match:
        data = json.loads(json_match.group(0))
        parsed_meters: list[DetectedMeterResult] = []
        raw_meters = data.get("meters")
        if isinstance(raw_meters, list):
            for idx, item in enumerate(raw_meters, start=1):
                if not isinstance(item, dict):
                    continue
                try:
                    m_val = float(str(item.get("recognized_value", 0)).replace(",", "."))
                except (TypeError, ValueError):
                    continue
                if m_val <= 0:
                    continue
                try:
                    m_conf = float(item.get("confidence", 0.85))
                except (TypeError, ValueError):
                    m_conf = 0.85
                parsed_meters.append(
                    DetectedMeterResult(
                        label=str(item.get("label") or f"Счётчик #{idx}"),
                        resource_type=str(item.get("resource_type") or "water"),
                        recognized_value=round(m_val, 3),
                        confidence=max(0.0, min(1.0, m_conf)),
                        raw_text=str(item.get("raw_text") or str(m_val)),
                    )
                )

        val = float(str(data.get("recognized_value", 0)).replace(",", "."))
        conf = float(data.get("confidence", 0.85))
        raw_text = str(data.get("raw_text") or str(val))
        if val <= 0 and parsed_meters:
            val = parsed_meters[0].recognized_value
            conf = max(conf, parsed_meters[0].confidence)
            raw_text = parsed_meters[0].raw_text

        return OcrResult(
            recognized_value=round(val, 3),
            confidence=max(0.0, min(1.0, conf)),
            raw_text=raw_text,
            mode="llm",
            meters=tuple(parsed_meters),
        )
    num_match = re.search(r"\d+(?:[.,]\d+)?", cleaned)
    if not num_match:
        raise ValueError("No numeric reading in OCR response")
    val = float(num_match.group(0).replace(",", "."))
    return OcrResult(
        recognized_value=round(val, 3),
        confidence=0.8,
        raw_text=num_match.group(0),
        mode="llm",
    )


def get_llm_provider() -> LLMProvider:
    """Return configured LLMProvider implementation based on settings.AI_PROVIDER."""
    provider_name = (settings.AI_PROVIDER or "plusvibe").strip().lower()
    if provider_name == "gigachat":
        return GigaChatProvider()
    if provider_name == "fallback":
        return DeterministicFallbackProvider()
    return PlusVibeProvider()
