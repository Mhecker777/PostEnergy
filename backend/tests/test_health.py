from pathlib import Path

from fastapi.testclient import TestClient

from app.main import app


client = TestClient(app)


def test_health_endpoint() -> None:
    response = client.get("/api/v1/health")
    assert response.status_code == 200
    payload = response.json()
    assert payload["status"] == "ok"
    assert "db" in payload
    assert "ai_provider" in payload


def test_swagger_and_openapi_available() -> None:
    docs_response = client.get("/api/docs")
    assert docs_response.status_code == 200
    assert "Swagger UI" in docs_response.text or "swagger-ui" in docs_response.text.lower()

    openapi_response = client.get("/api/openapi.json")
    assert openapi_response.status_code == 200
    schema = openapi_response.json()
    assert "/api/v1/health" in schema.get("paths", {})


def test_entrypoint_uses_lf_line_endings() -> None:
    entrypoint = Path(__file__).resolve().parents[1] / "entrypoint.sh"
    raw = entrypoint.read_bytes()
    assert b"\r\n" not in raw
    assert b"\r" not in raw
