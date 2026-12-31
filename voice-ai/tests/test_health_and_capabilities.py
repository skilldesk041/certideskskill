"""Tests for /health, /ready, and /api/v1/capabilities."""

from __future__ import annotations

from fastapi.testclient import TestClient


def test_health_endpoint(client: TestClient) -> None:
    res = client.get("/health")
    assert res.status_code == 200
    body = res.json()
    assert body["ok"] is True
    assert body["data"]["status"] == "healthy"
    assert body["data"]["feature_enabled"] is False
    assert body["data"]["outbound_calling_enabled"] is False


def test_ready_reports_unavailable_providers_honestly(client: TestClient) -> None:
    res = client.get("/ready")
    assert res.status_code == 200
    data = res.json()["data"]
    assert data["ready"] is True
    assert data["outbound_calling_enabled"] is False
    for key in ("stt", "tts", "llm", "vad", "telephony"):
        assert data["providers"][key]["available"] is False


def test_capabilities_lists_all_session_states(client: TestClient) -> None:
    res = client.get("/api/v1/capabilities")
    assert res.status_code == 200
    data = res.json()["data"]
    assert data["real_calls_permitted"] is False
    assert data["phase"] == 1
    assert "CREATED" in data["session_states"]
    assert "CANCELLED" in data["session_states"]
    assert "COMPLETED" in data["session_states"]
