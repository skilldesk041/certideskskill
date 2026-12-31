"""WebSocket lifecycle, auth, and cleanup tests."""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient
from starlette.websockets import WebSocketDisconnect


def test_websocket_rejects_unauthenticated(client: TestClient) -> None:
    with (
        pytest.raises(WebSocketDisconnect) as exc,
        client.websocket_connect("/api/v1/voice/stream?session_id=VS_TEST"),
    ):
        pass
    assert exc.value.code == 4401


def test_websocket_ping_provider_unavailable_and_stop(
    client: TestClient,
    super_admin_token: str,
) -> None:
    created = client.post(
        "/api/v1/sessions",
        headers={"Authorization": f"Bearer {super_admin_token}"},
        json={"purpose": "ws_test"},
    )
    session_id = created.json()["data"]["session_id"]

    ws_url = f"/api/v1/voice/stream?session_id={session_id}&token={super_admin_token}"
    with client.websocket_connect(ws_url) as ws:
        connected = ws.receive_json()
        assert connected["type"] == "connected"
        assert connected["payload"]["state"] == "CONNECTED"
        assert connected["payload"]["outbound_calling_enabled"] is False

        ws.send_json({"type": "ping", "payload": {"seq": 1}})
        pong = ws.receive_json()
        assert pong["type"] == "pong"
        assert pong["payload"]["echo"]["seq"] == 1

        ws.send_json({"type": "start"})
        unavailable = ws.receive_json()
        assert unavailable["type"] == "provider_unavailable"
        assert unavailable["payload"]["provider_type"] == "stt"

        ws.send_json({"type": "stop"})
        ended = ws.receive_json()
        assert ended["type"] == "session_ended"
        assert ended["payload"]["state"] == "COMPLETED"

    fetched = client.get(
        f"/api/v1/sessions/{session_id}",
        headers={"Authorization": f"Bearer {super_admin_token}"},
    )
    assert fetched.json()["data"]["state"] == "COMPLETED"
