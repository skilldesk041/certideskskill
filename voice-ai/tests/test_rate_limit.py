"""Rate limiting tests."""

from __future__ import annotations

from app.core.config import Settings
from app.core.security import create_dev_token
from app.main import create_app
from fastapi.testclient import TestClient


def test_rate_limit_enforced_with_429() -> None:
    secret = "rate-limit-test-secret-key-32bytes"
    settings = Settings(
        voice_ai_env="test",
        voice_ai_dev_auth_enabled=True,
        voice_ai_dev_auth_secret=secret,
        voice_ai_rate_limit_requests=2,
        voice_ai_rate_limit_window_seconds=60,
        voice_ai_max_concurrent_sessions=10,
        voice_ai_max_concurrent_sessions_per_institute=10,
    )
    token = create_dev_token({"uid": "su_rl", "role": "super_admin"}, secret)
    headers = {"Authorization": f"Bearer {token}"}

    with TestClient(create_app(settings)) as client:
        assert client.post("/api/v1/sessions", headers=headers, json={}).status_code == 201
        assert client.post("/api/v1/sessions", headers=headers, json={}).status_code == 201
        third = client.post("/api/v1/sessions", headers=headers, json={})
        assert third.status_code == 429
        assert third.json()["error"]["code"] == "RATE_LIMIT_EXCEEDED"
        assert "retry-after" in {k.lower() for k in third.headers}
