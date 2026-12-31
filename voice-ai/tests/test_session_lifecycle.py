"""Session lifecycle state machine, idempotency, limits, and cleanup tests."""

from __future__ import annotations

import pytest
from app.core.exceptions import InvalidTransitionError
from app.models.auth import AuthenticatedPrincipal, UserRole
from app.models.session import CreateSessionRequest, SessionState
from fastapi.testclient import TestClient


def test_session_idempotency_and_concurrency_limits(
    client: TestClient,
    inst_a_admin_token: str,
) -> None:
    headers = {"Authorization": f"Bearer {inst_a_admin_token}"}
    first = client.post(
        "/api/v1/sessions",
        headers=headers,
        json={"purpose": "diagnostic", "idempotency_key": "idem-1"},
    )
    second = client.post(
        "/api/v1/sessions",
        headers=headers,
        json={"purpose": "diagnostic", "idempotency_key": "idem-1"},
    )
    assert first.status_code == 201
    assert second.status_code == 201
    assert first.json()["data"]["session_id"] == second.json()["data"]["session_id"]

    # Second distinct session hits per-institute cap of 2
    s2 = client.post("/api/v1/sessions", headers=headers, json={"purpose": "diagnostic"})
    assert s2.status_code == 201

    s3 = client.post("/api/v1/sessions", headers=headers, json={"purpose": "diagnostic"})
    assert s3.status_code == 409
    assert s3.json()["error"]["code"] == "INSTITUTE_SESSION_LIMIT_REACHED"

    # Cancelling one frees capacity
    sid = first.json()["data"]["session_id"]
    cancelled = client.delete(f"/api/v1/sessions/{sid}", headers=headers)
    assert cancelled.status_code == 200
    assert cancelled.json()["data"]["state"] == "CANCELLED"

    s4 = client.post("/api/v1/sessions", headers=headers, json={"purpose": "diagnostic"})
    assert s4.status_code == 201


@pytest.mark.asyncio
async def test_invalid_state_transition_rejected(client: TestClient) -> None:
    manager = client.app.state.sessions
    principal = AuthenticatedPrincipal(
        uid="su_1",
        role=UserRole.SUPER_ADMIN,
        institute_id="platform",
    )
    session = await manager.create_session(principal, CreateSessionRequest(purpose="test"))
    assert session.state == SessionState.CREATED

    with pytest.raises(InvalidTransitionError):
        await manager.transition(principal, session.session_id, SessionState.SPEAKING)

    # Valid path: CREATED -> CONNECTING -> CONNECTED -> COMPLETED
    await manager.transition(principal, session.session_id, SessionState.CONNECTING)
    await manager.transition(principal, session.session_id, SessionState.CONNECTED)
    await manager.transition(principal, session.session_id, SessionState.COMPLETED)

    # Cannot transition out of terminal state
    with pytest.raises(InvalidTransitionError):
        await manager.transition(principal, session.session_id, SessionState.LISTENING)
