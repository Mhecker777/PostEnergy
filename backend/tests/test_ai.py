from collections.abc import Generator
import json

from fastapi.testclient import TestClient
import httpx
import pytest
from sqlalchemy import create_engine, select
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import StaticPool

from app.core.config import settings
from app.core.security import create_access_token
from app.db.base import Base
from app.db.models.office import PostOffice
from app.db.models.user import User
from app.db.session import get_db
from app.main import app
from app.seed import seed
from app.services.ai.context_builder import (
    ai_rate_limiter,
    chat_cache,
    load_knowledge_base,
)


@pytest.fixture()
def seeded_db() -> Generator[Session, None, None]:
    chat_cache.clear()
    ai_rate_limiter.clear()

    engine = create_engine(
        "sqlite+pysqlite:///:memory:",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
        future=True,
    )
    Base.metadata.create_all(bind=engine)
    TestingSessionLocal = sessionmaker(
        bind=engine, autocommit=False, autoflush=False, class_=Session
    )

    with TestingSessionLocal() as session:
        seed(session)

        def _override_get_db() -> Generator[Session, None, None]:
            with TestingSessionLocal() as s:
                yield s

        app.dependency_overrides[get_db] = _override_get_db
        try:
            yield session
        finally:
            app.dependency_overrides.clear()
            chat_cache.clear()
            ai_rate_limiter.clear()


def _auth(db: Session, role: str) -> dict[str, str]:
    user = db.scalar(select(User).where(User.role == role))
    assert user is not None
    return {"Authorization": f"Bearer {create_access_token(user.id, user.role)}"}


def test_knowledge_base_has_20_to_25_cards() -> None:
    cards = load_knowledge_base()
    assert 20 <= len(cards) <= 25
    for card in cards:
        assert card["title"]
        assert card["source_label"]
        assert card["summary"]


def test_ai_chat_fallback_contexts_map_office_dashboard(
    seeded_db: Session, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(settings, "PLUSVIBE_API_KEY", "")
    monkeypatch.setattr(settings, "PLUSVIBE_BASE_URL", "")
    client = TestClient(app)
    admin_h = _auth(seeded_db, "admin")

    # 1. map context
    map_resp = client.post(
        "/api/v1/ai/chat",
        headers=admin_h,
        json={
            "message": "Какие проблемные зоны сейчас критичны?",
            "history": [],
            "screen_context": {"page": "map", "period": "2026-11"},
        },
    )
    assert map_resp.status_code == 200
    map_data = map_resp.json()
    assert map_data["mode"] == "fallback"
    assert "Карта сети ОПС" in map_data["context_label"]
    assert len(map_data["sources"]) >= 1
    assert len(map_data["quick_prompts"]) >= 2

    # 2. office_detail context (ОПС 620014 with heat_overheat_gsop)
    o_620014 = seeded_db.scalar(
        select(PostOffice).where(PostOffice.postal_code == "620014")
    )
    assert o_620014 is not None
    office_resp = client.post(
        "/api/v1/ai/chat",
        headers=admin_h,
        json={
            "message": "Почему здесь перерасход и что сделать?",
            "history": [],
            "screen_context": {
                "page": "office_detail",
                "office_id": o_620014.id,
                "period": "2026-11",
            },
        },
    )
    assert office_resp.status_code == 200
    office_data = office_resp.json()
    assert office_data["mode"] == "fallback"
    assert "620014" in office_data["context_label"]
    assert "620014" in office_data["answer_md"]
    assert "ИТП" in office_data["answer_md"] or "ГСОП" in office_data["answer_md"]

    # 3. dashboard context
    dash_resp = client.post(
        "/api/v1/ai/chat",
        headers=admin_h,
        json={
            "message": "Выполняем ли мы цель 261-ФЗ?",
            "history": [],
            "screen_context": {"page": "dashboard", "period": "2026-11"},
        },
    )
    assert dash_resp.status_code == 200
    dash_data = dash_resp.json()
    assert dash_data["mode"] == "fallback"
    assert "Сводный дашборд сети" in dash_data["context_label"]
    assert "30" in dash_data["answer_md"]


def test_plusvibe_provider_passes_facts_scrubs_pii_and_handles_timeout(
    seeded_db: Session, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(settings, "AI_PROVIDER", "plusvibe")
    monkeypatch.setattr(settings, "AI_MODEL", "deepseek-v4.1-flash")
    monkeypatch.setattr(settings, "PLUSVIBE_BASE_URL", "https://api.plusvibe.example/v1")
    monkeypatch.setattr(settings, "PLUSVIBE_API_KEY", "test-secret-token")

    captured_requests: list[dict[str, object]] = []

    class MockClient:
        def __init__(self, timeout: float = 15.0) -> None:
            self.timeout = timeout

        def __enter__(self) -> "MockClient":
            return self

        def __exit__(self, *args: object) -> None:
            return None

        def post(self, url: str, headers: dict[str, str], json: dict[str, object]) -> httpx.Response:
            captured_requests.append({"url": url, "headers": headers, "json": json})
            return httpx.Response(
                200,
                json={
                    "choices": [
                        {
                            "message": {
                                "content": "По ОПС №191025 выявлена протечка воды (+180%)."
                            }
                        }
                    ]
                },
                request=httpx.Request("POST", url),
            )

    monkeypatch.setattr(httpx, "Client", MockClient)

    o_191025 = seeded_db.scalar(
        select(PostOffice).where(PostOffice.postal_code == "191025")
    )
    assert o_191025 is not None

    client = TestClient(app)
    admin_h = _auth(seeded_db, "admin")
    resp = client.post(
        "/api/v1/ai/chat",
        headers=admin_h,
        json={
            "message": "Мой email secret@example.ru и тел +79991234567 — разбери ОПС",
            "history": [],
            "screen_context": {
                "page": "office_detail",
                "office_id": o_191025.id,
                "period": "2026-11",
            },
        },
    )
    assert resp.status_code == 200
    body = resp.json()
    assert body["mode"] == "llm"
    assert "191025" in body["answer_md"]

    assert len(captured_requests) == 1
    sent_payload = captured_requests[0]["json"]
    assert isinstance(sent_payload, dict)
    assert sent_payload["model"] == "deepseek-v4.1-flash"
    assert sent_payload["max_tokens"] == 2000
    assert "LaTeX" in sent_payload["messages"][0]["content"]
    serialized = json.dumps(sent_payload, ensure_ascii=False)
    assert "191025" in serialized
    assert "water_leak" in serialized
    assert "secret@example.ru" not in serialized
    assert "+79991234567" not in serialized
    assert "demo1234" not in serialized

    # Timeout from external API must gracefully fall back without 500
    chat_cache.clear()

    class TimeoutClient:
        def __init__(self, timeout: float = 15.0) -> None:
            pass

        def __enter__(self) -> "TimeoutClient":
            return self

        def __exit__(self, *args: object) -> None:
            return None

        def post(self, url: str, headers: dict[str, str], json: dict[str, object]) -> httpx.Response:
            raise httpx.ReadTimeout("timed out")

    monkeypatch.setattr(httpx, "Client", TimeoutClient)
    timeout_resp = client.post(
        "/api/v1/ai/chat",
        headers=admin_h,
        json={
            "message": "Что делать при таймауте?",
            "history": [],
            "screen_context": {
                "page": "office_detail",
                "office_id": o_191025.id,
                "period": "2026-11",
            },
        },
    )
    assert timeout_resp.status_code == 200
    assert timeout_resp.json()["mode"] == "fallback"
    assert "191025" in timeout_resp.json()["answer_md"]


def test_ocr_photo_with_mock_and_fallback(
    seeded_db: Session, monkeypatch: pytest.MonkeyPatch
) -> None:
    client = TestClient(app)
    staff_h = _auth(seeded_db, "staff")
    png_bytes = b"\x89PNG\r\n\x1a\n" + b"\x00" * 32

    # 1. Fallback mode (no API key) must return 422 instead of 200 with 0.0
    monkeypatch.setattr(settings, "PLUSVIBE_API_KEY", "")
    monkeypatch.setattr(settings, "PLUSVIBE_BASE_URL", "")
    fb_resp = client.post(
        "/api/v1/readings/ocr-photo",
        headers=staff_h,
        files={"file": ("meter.png", png_bytes, "image/png")},
    )
    assert fb_resp.status_code == 422
    assert "Не удалось распознать показания" in fb_resp.json()["detail"]

    # 1b. Low confidence or zero value from LLM must also return 422
    monkeypatch.setattr(settings, "AI_PROVIDER", "plusvibe")
    monkeypatch.setattr(settings, "PLUSVIBE_BASE_URL", "https://api.plusvibe.example/v1")
    monkeypatch.setattr(settings, "PLUSVIBE_API_KEY", "test-secret-token")

    class ZeroOcrClient:
        def __init__(self, timeout: float = 15.0) -> None:
            pass

        def __enter__(self) -> "ZeroOcrClient":
            return self

        def __exit__(self, *args: object) -> None:
            return None

        def post(self, url: str, headers: dict[str, str], json: dict[str, object]) -> httpx.Response:
            return httpx.Response(
                200,
                json={
                    "choices": [
                        {
                            "message": {
                                "content": '{"recognized_value": 0.0, "confidence": 0.15, "raw_text": ""}'
                            }
                        }
                    ]
                },
                request=httpx.Request("POST", url),
            )

    monkeypatch.setattr(httpx, "Client", ZeroOcrClient)
    zero_resp = client.post(
        "/api/v1/readings/ocr-photo",
        headers=staff_h,
        files={"file": ("black.png", png_bytes, "image/png")},
    )
    assert zero_resp.status_code == 422
    assert "Не удалось распознать показания" in zero_resp.json()["detail"]

    # 2. Mocked PlusVibe vision response
    monkeypatch.setattr(settings, "AI_PROVIDER", "plusvibe")
    monkeypatch.setattr(settings, "PLUSVIBE_BASE_URL", "https://api.plusvibe.example/v1")
    monkeypatch.setattr(settings, "PLUSVIBE_API_KEY", "test-secret-token")

    class MockOcrClient:
        def __init__(self, timeout: float = 15.0) -> None:
            pass

        def __enter__(self) -> "MockOcrClient":
            return self

        def __exit__(self, *args: object) -> None:
            return None

        def post(self, url: str, headers: dict[str, str], json: dict[str, object]) -> httpx.Response:
            return httpx.Response(
                200,
                json={
                    "choices": [
                        {
                            "message": {
                                "content": '{"recognized_value": 15420.5, "confidence": 0.92, "raw_text": "015420.5"}'
                            }
                        }
                    ]
                },
                request=httpx.Request("POST", url),
            )

    monkeypatch.setattr(httpx, "Client", MockOcrClient)
    llm_resp = client.post(
        "/api/v1/readings/ocr-photo",
        headers=staff_h,
        files={"file": ("meter.png", png_bytes, "image/png")},
    )
    assert llm_resp.status_code == 200
    ocr_data = llm_resp.json()
    assert ocr_data["mode"] == "llm"
    assert ocr_data["recognized_value"] == 15420.5
    assert ocr_data["confidence"] == 0.92
    assert ocr_data["raw_text"] == "015420.5"

    # 3. Multi-meter photo (cold + hot water) and reasoning_content fallback
    class DualMeterOcrClient:
        def __init__(self, timeout: float = 30.0) -> None:
            pass

        def __enter__(self) -> "DualMeterOcrClient":
            return self

        def __exit__(self, *args: object) -> None:
            return None

        def post(self, url: str, headers: dict[str, str], json: dict[str, object]) -> httpx.Response:
            return httpx.Response(
                200,
                json={
                    "choices": [
                        {
                            "message": {
                                "content": "",
                                "reasoning_content": '{"recognized_value": 142.5, "confidence": 0.96, "raw_text": "00142.5", "meters": [{"label": "Холодная вода", "resource_type": "water", "recognized_value": 142.5, "confidence": 0.96, "raw_text": "00142.5"}, {"label": "Горячая вода", "resource_type": "water", "recognized_value": 89.3, "confidence": 0.95, "raw_text": "00089.3"}]}',
                            }
                        }
                    ]
                },
                request=httpx.Request("POST", url),
            )

    monkeypatch.setattr(httpx, "Client", DualMeterOcrClient)
    dual_resp = client.post(
        "/api/v1/readings/ocr-photo",
        headers=staff_h,
        files={"file": ("dual_water.png", png_bytes, "image/png")},
    )
    assert dual_resp.status_code == 200
    dual_data = dual_resp.json()
    assert dual_data["recognized_value"] == 142.5
    assert len(dual_data["meters"]) == 2
    assert dual_data["meters"][0]["label"] == "Холодная вода"
    assert dual_data["meters"][1]["label"] == "Горячая вода"
    assert dual_data["meters"][1]["recognized_value"] == 89.3


def test_ai_chat_rate_limit_20_per_minute(
    seeded_db: Session, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(settings, "PLUSVIBE_API_KEY", "")
    client = TestClient(app)
    admin_h = _auth(seeded_db, "admin")

    for idx in range(20):
        resp = client.post(
            "/api/v1/ai/chat",
            headers=admin_h,
            json={
                "message": f"Вопрос номер {idx}",
                "history": [],
                "screen_context": {"page": "dashboard", "period": "2026-11"},
            },
        )
        assert resp.status_code == 200

    limited = client.post(
        "/api/v1/ai/chat",
        headers=admin_h,
        json={
            "message": "Вопрос 21",
            "history": [],
            "screen_context": {"page": "dashboard", "period": "2026-11"},
        },
    )
    assert limited.status_code == 429
