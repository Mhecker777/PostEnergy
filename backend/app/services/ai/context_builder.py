from collections import deque
from dataclasses import dataclass
from functools import lru_cache
import json
from pathlib import Path
import re
from threading import Lock
import time
from typing import Any

from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.security import verify_office_scope
from app.db.models.analytics import Anomaly, MaintenanceTask, Recommendation
from app.db.models.geo import Region, WeatherMonthly
from app.db.models.office import MeterReading, PostOffice
from app.db.models.user import User
from app.schemas.ai import AiChatRequest, AiChatResponse, ScreenContextIn
from app.services.ai.provider import LLMProvider, get_llm_provider


KB_PATH = Path(__file__).resolve().parent / "knowledge_base.json"

SYSTEM_PROMPT = (
    "Ты — эксперт-энергоаудитор Почты России (261-ФЗ, ГОСТ Р ИСО 50001). "
    "Отвечай сжато, структурированно и на русском языке, опираясь строго на переданные факты из БД "
    "и карточки базы знаний. Никогда не выдумывай цифры и не запрашивай персональные данные. "
    "НЕ используй синтаксис LaTeX (\\frac, \\left, \\right, \\qquad, \\max, \\text). "
    "Записывай все формулы обычным читаемым текстом с использованием символов ×, ÷, /, ², ³. "
    "Например: E = Q / (S × ГСОП). "
    "Никогда не выводи внутренние enum-ключи (например, heat_overheat_gsop, electric_overuse, "
    "water_leak, gas_boiler_degradation, verification_risk). Всегда переводи их на русский язык "
    "(например, «перетоп ИТП», «перерасход электроэнергии», «протечка воды», «деградация котла», «риск просрочки поверки»)."
)

EMAIL_RE = re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}")
PHONE_RE = re.compile(r"(?:\+7|8)[\s\-()]*\d{3}[\s\-()]*\d{3}[\s\-]*\d{2}[\s\-]*\d{2}")

HEATING_LABELS_RU = {
    "central": "центральное отопление",
    "gas_boiler": "автономный газовый котёл",
    "electric": "электроотопление",
}

ANOMALY_LABELS_RU = {
    "electric_overuse": "Перерасход электроэнергии",
    "water_leak": "Подозрение на протечку воды",
    "heat_overheat_gsop": "Перетоп ИТП сверх ГСОП",
    "gas_boiler_degradation": "Деградация газового котла",
    "verification_risk": "Риск просрочки поверки (261-ФЗ)",
}

SEVERITY_LABELS_RU = {
    "warning": "предупреждение",
    "critical": "критично",
}


@dataclass
class _CacheEntry:
    expires_at: float
    response: AiChatResponse


class InMemoryTTLCache:
    """Thread-safe in-memory TTL cache for AI quick-prompt responses."""

    def __init__(self, ttl_seconds: int = 600, max_items: int = 256) -> None:
        self._ttl = ttl_seconds
        self._max_items = max_items
        self._store: dict[str, _CacheEntry] = {}
        self._lock = Lock()

    def get(self, key: str) -> AiChatResponse | None:
        now = time.monotonic()
        with self._lock:
            entry = self._store.get(key)
            if entry is None:
                return None
            if entry.expires_at <= now:
                del self._store[key]
                return None
            return entry.response

    def set(self, key: str, value: AiChatResponse) -> None:
        now = time.monotonic()
        with self._lock:
            if len(self._store) >= self._max_items:
                expired = [k for k, v in self._store.items() if v.expires_at <= now]
                for k in expired:
                    del self._store[k]
                if len(self._store) >= self._max_items:
                    oldest_key = next(iter(self._store))
                    del self._store[oldest_key]
            self._store[key] = _CacheEntry(
                expires_at=now + self._ttl, response=value
            )

    def clear(self) -> None:
        with self._lock:
            self._store.clear()


class SlidingWindowRateLimiter:
    """Thread-safe 20 req/min rate limiter keyed by user/IP."""

    def __init__(self, max_requests: int = 20, window_seconds: int = 60) -> None:
        self._max_requests = max_requests
        self._window = window_seconds
        self._events: dict[str, deque[float]] = {}
        self._lock = Lock()

    def check_and_record(self, key: str) -> None:
        now = time.monotonic()
        cutoff = now - self._window
        with self._lock:
            bucket = self._events.setdefault(key, deque())
            while bucket and bucket[0] <= cutoff:
                bucket.popleft()
            if len(bucket) >= self._max_requests:
                raise HTTPException(
                    status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                    detail="Превышен лимит обращений к ИИ-ассистенту (20 запросов в минуту). Попробуйте через минуту.",
                )
            bucket.append(now)

    def clear(self) -> None:
        with self._lock:
            self._events.clear()


chat_cache = InMemoryTTLCache(ttl_seconds=600)
ai_rate_limiter = SlidingWindowRateLimiter(max_requests=20, window_seconds=60)


@lru_cache
def load_knowledge_base() -> list[dict[str, Any]]:
    """Load structured energy-efficiency knowledge base cards from JSON."""
    raw = KB_PATH.read_text(encoding="utf-8")
    data = json.loads(raw)
    assert isinstance(data, list)
    return data


def scrub_pii_text(text: str) -> str:
    """Mask email addresses and phone numbers before sending text to external LLMs."""
    cleaned = EMAIL_RE.sub("[email скрыт]", text)
    cleaned = PHONE_RE.sub("[телефон скрыт]", cleaned)
    return cleaned


def _parse_period(period_str: str | None) -> tuple[int, int]:
    if period_str:
        match = re.match(r"^(\d{4})-(\d{2})$", period_str.strip())
        if match:
            return int(match.group(1)), int(match.group(2))
    return 2026, 11


def _select_relevant_kb_cards(
    user_message: str,
    screen_context: ScreenContextIn,
    facts: dict[str, Any],
    limit: int = 4,
) -> list[dict[str, Any]]:
    cards = load_knowledge_base()
    query_tokens = set(re.findall(r"[а-яёa-z0-9_\-]+", user_message.lower()))
    query_tokens.add(screen_context.page.lower())

    for anom in facts.get("anomalies", []):
        if isinstance(anom, dict) and anom.get("anomaly_type"):
            query_tokens.add(str(anom["anomaly_type"]).lower())
    if facts.get("postal_code"):
        query_tokens.add(str(facts["postal_code"]))

    scored: list[tuple[int, int, dict[str, Any]]] = []
    for idx, card in enumerate(cards):
        tags = [str(t).lower() for t in card.get("tags", [])]
        title_low = str(card.get("title", "")).lower()
        summary_low = str(card.get("summary", "")).lower()
        score = 0
        for tag in tags:
            if tag in query_tokens or any(tok in tag for tok in query_tokens if len(tok) >= 3):
                score += 3
        for tok in query_tokens:
            if len(tok) >= 4 and (tok in title_low or tok in summary_low):
                score += 1
        scored.append((score, -idx, card))

    scored.sort(reverse=True)
    selected = [item[2] for item in scored[:limit]]
    return selected


def _build_quick_prompts(page: str, facts: dict[str, Any]) -> list[str]:
    if "postal_code" in facts:
        code = facts["postal_code"]
        return [
            f"Почему в ОПС №{code} возник перерасход и что сделать первым?",
            f"Оцени окупаемость рекомендуемых мер для ОПС №{code}",
            "Проверь влияние погоды ГСОП и риски по 261-ФЗ",
        ]
    if page == "map":
        return [
            "Какие 3 отделения на карте требуют срочного выезда?",
            "Где есть алерты безопасности и риски поверки 261-ФЗ?",
            "Сравни проблемные зоны по регионам",
        ]
    if page in ("tasks", "my_office"):
        return [
            "Какие счётчики попадают под штраф ×1,5 по 261-ФЗ?",
            "Составь чек-лист снижения ночного расхода ОПС",
        ]
    return [
        "Выполняем ли мы цель −3% по 261-ФЗ и что даст наибольший эффект?",
        "Назови Топ-3 проблемных ОПС и быстрые меры с окупаемостью до года",
        "Как ГСОП объясняет рост счетов в Екатеринбурге?",
    ]


def build_live_context(
    db: Session,
    current_user: User,
    screen_context: ScreenContextIn,
) -> tuple[dict[str, Any], str]:
    """Gather anonymized live DB metrics and a Russian context label within RBAC scope."""
    year, month = _parse_period(screen_context.period)

    target_office_id = screen_context.office_id
    if current_user.role in ("staff", "manager"):
        target_office_id = current_user.post_office_id

    if target_office_id is not None:
        office = db.get(PostOffice, target_office_id)
        if office is not None:
            try:
                verify_office_scope(current_user, office)
            except HTTPException:
                office = None

        if office is not None:
            region = db.get(Region, office.region_id)
            region_name = region.name if region else ""
            city_hint = region_name.split(" и ")[0] if region_name else ""
            context_label = (
                f"ОПС №{office.postal_code} ({city_hint})"
                if city_hint
                else f"ОПС №{office.postal_code}"
            )

            readings = db.scalars(
                select(MeterReading).where(
                    MeterReading.post_office_id == office.id,
                    MeterReading.period_year == year,
                    MeterReading.period_month == month,
                )
            ).all()
            cost_month = round(sum(float(r.cost_rub) for r in readings), 2)

            weather = db.scalar(
                select(WeatherMonthly).where(
                    WeatherMonthly.region_id == office.region_id,
                    WeatherMonthly.year == year,
                    WeatherMonthly.month == month,
                )
            )
            gsop_note = (
                f"средняя температура {weather.avg_temp_c:+.1f} °C, ГСОП={weather.hdd_gsop:.0f}"
                if weather is not None
                else None
            )

            anomalies = db.scalars(
                select(Anomaly)
                .where(
                    Anomaly.post_office_id == office.id,
                    Anomaly.status != "resolved",
                )
                .order_by(Anomaly.overpay_rub_month.desc())
            ).all()
            recommendations = db.scalars(
                select(Recommendation)
                .where(
                    Recommendation.post_office_id == office.id,
                    Recommendation.status.in_(("new", "in_progress")),
                )
                .order_by(Recommendation.saving_rub_year.desc())
            ).all()

            facts: dict[str, Any] = {
                "scope_title": f"{office.name} ({office.address})",
                "postal_code": office.postal_code,
                "region_name": region_name,
                "office_type": office.office_type_code,
                "heating_type_ru": HEATING_LABELS_RU.get(
                    office.heating_type, office.heating_type
                ),
                "area_m2": office.area_m2,
                "period": f"{year}-{month:02d}",
                "cost_rub_month": cost_month,
                "gsop_note": gsop_note,
                "anomalies": [
                    {
                        "anomaly_type": a.anomaly_type,
                        "title": ANOMALY_LABELS_RU.get(a.anomaly_type, a.anomaly_type),
                        "severity_ru": SEVERITY_LABELS_RU.get(a.severity, a.severity),
                        "is_safety_alert": a.is_safety_alert,
                        "deviation_pct": a.deviation_pct,
                        "overpay_rub_month": round(float(a.overpay_rub_month), 2),
                        "explanation": a.explanation_text,
                    }
                    for a in anomalies
                ],
                "recommendations": [
                    {
                        "measure_code": r.measure_code,
                        "title": r.title,
                        "saving_rub_month": round(float(r.saving_rub_month), 2),
                        "saving_rub_year": round(float(r.saving_rub_year), 2),
                        "capex_rub": round(float(r.capex_rub), 2),
                        "payback_months": r.payback_months,
                    }
                    for r in recommendations
                ],
            }
            return facts, context_label

    # Network or Region context
    office_stmt = select(PostOffice)
    effective_region_id = screen_context.region_id
    if current_user.role == "regional":
        effective_region_id = current_user.region_id

    if effective_region_id is not None:
        office_stmt = office_stmt.where(PostOffice.region_id == effective_region_id)

    offices = db.scalars(office_stmt).all()
    office_ids = [o.id for o in offices]
    offices_by_id = {o.id: o for o in offices}

    page_titles = {
        "map": "Карта сети ОПС",
        "dashboard": "Сводный дашборд сети",
        "offices": "Реестр отделений",
        "tasks": "Календарь работ и поверки",
        "analytics": "Аналитика и симулятор",
        "hr_rating": "HR-рейтинг ОПС",
    }
    base_label = page_titles.get(screen_context.page, "Сеть ОПС")
    if effective_region_id is not None:
        reg = db.get(Region, effective_region_id)
        if reg is not None:
            base_label = f"{base_label} · {reg.name}"
    context_label = f"{base_label} ({year}-{month:02d})"

    if not office_ids:
        return {"scope_title": context_label, "offices_count": 0}, context_label

    readings = db.scalars(
        select(MeterReading).where(
            MeterReading.post_office_id.in_(office_ids),
            MeterReading.period_year == year,
            MeterReading.period_month == month,
        )
    ).all()
    total_cost = round(sum(float(r.cost_rub) for r in readings), 2)

    open_anoms = db.scalars(
        select(Anomaly).where(
            Anomaly.post_office_id.in_(office_ids),
            Anomaly.status != "resolved",
        )
    ).all()
    active_recs = db.scalars(
        select(Recommendation).where(
            Recommendation.post_office_id.in_(office_ids),
            Recommendation.status.in_(("new", "in_progress")),
        )
    ).all()
    overdue_tasks_count = len(
        db.scalars(
            select(MaintenanceTask.id).where(
                MaintenanceTask.post_office_id.in_(office_ids),
                MaintenanceTask.status == "overdue",
            )
        ).all()
    )

    anom_cnt_by_office: dict[int, int] = {}
    for a in open_anoms:
        anom_cnt_by_office[a.post_office_id] = (
            anom_cnt_by_office.get(a.post_office_id, 0) + 1
        )
    rec_saving_by_office: dict[int, float] = {}
    for rec in active_recs:
        rec_saving_by_office[rec.post_office_id] = (
            rec_saving_by_office.get(rec.post_office_id, 0.0)
            + float(rec.saving_rub_month)
        )

    top_problem_ids = sorted(
        anom_cnt_by_office.keys(),
        key=lambda oid: (-anom_cnt_by_office[oid], -rec_saving_by_office.get(oid, 0.0)),
    )[:3]

    facts = {
        "scope_title": context_label,
        "period": f"{year}-{month:02d}",
        "offices_count": len(offices),
        "total_cost_rub": total_cost,
        "open_anomalies": len(open_anoms),
        "safety_alerts": sum(1 for a in open_anoms if a.is_safety_alert),
        "overdue_tasks": overdue_tasks_count,
        "potential_saving_rub_year": round(
            sum(float(r.saving_rub_year) for r in active_recs), 2
        ),
        "anomalies": [
            {"title": ANOMALY_LABELS_RU.get(a.anomaly_type, a.anomaly_type)}
            for a in open_anoms[:5]
        ],
        "top_problem_offices": [
            {
                "postal_code": offices_by_id[oid].postal_code,
                "name": offices_by_id[oid].name,
                "open_anomalies": anom_cnt_by_office[oid],
                "potential_saving_rub_month": round(
                    rec_saving_by_office.get(oid, 0.0), 2
                ),
            }
            for oid in top_problem_ids
        ],
    }
    return facts, context_label


def handle_ai_chat(
    db: Session,
    current_user: User,
    payload: AiChatRequest,
    *,
    rate_limit_key: str,
    provider: LLMProvider | None = None,
) -> AiChatResponse:
    """Execute contextual AI chat with PII scrubbing, TTL cache, rate limit, and fallback."""
    ai_rate_limiter.check_and_record(rate_limit_key)

    cleaned_message = scrub_pii_text(payload.message.strip())
    cleaned_history = [
        {"role": h.role, "content": scrub_pii_text(h.content)}
        for h in payload.history
    ]

    cache_key: str | None = None
    if not cleaned_history:
        cache_key = json.dumps(
            {
                "role": current_user.role,
                "user_office": current_user.post_office_id,
                "user_region": current_user.region_id,
                "page": payload.screen_context.page,
                "office_id": payload.screen_context.office_id,
                "region_id": payload.screen_context.region_id,
                "period": payload.screen_context.period,
                "msg": cleaned_message.lower(),
            },
            sort_keys=True,
            ensure_ascii=False,
        )
        cached = chat_cache.get(cache_key)
        if cached is not None:
            return cached

    facts, context_label = build_live_context(
        db, current_user, payload.screen_context
    )
    kb_cards = _select_relevant_kb_cards(
        cleaned_message, payload.screen_context, facts, limit=4
    )
    quick_prompts = _build_quick_prompts(payload.screen_context.page, facts)

    active_provider = provider or get_llm_provider()
    llm_result = active_provider.generate_chat(
        SYSTEM_PROMPT,
        cleaned_message,
        cleaned_history,
        facts,
        kb_cards,
    )

    sources = [str(card["source_label"]) for card in kb_cards[:3]]
    response = AiChatResponse(
        answer_md=llm_result.answer_md,
        context_label=context_label,
        sources=sources,
        quick_prompts=quick_prompts,
        mode=llm_result.mode,  # type: ignore[arg-type]
    )

    if cache_key is not None:
        chat_cache.set(cache_key, response)

    return response
