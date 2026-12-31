"""Authentication, RBAC, tenant isolation, and session ownership tests."""

from __future__ import annotations

from app.core.security import create_dev_token
from fastapi.testclient import TestClient

from tests.conftest import TEST_DEV_SECRET


def test_missing_token_returns_401(client: TestClient) -> None:
    res = client.post("/api/v1/sessions", json={"purpose": "diagnostic"})
    assert res.status_code == 401
    assert res.json()["ok"] is False
    assert res.json()["error"]["code"] == "MISSING_TOKEN"


def test_expired_dev_token_returns_401(client: TestClient) -> None:
    expired = create_dev_token(
        {"uid": "u1", "role": "super_admin"},
        TEST_DEV_SECRET,
        ttl_seconds=-10,
    )
    res = client.post(
        "/api/v1/sessions",
        headers={"Authorization": f"Bearer {expired}"},
        json={"purpose": "diagnostic"},
    )
    assert res.status_code == 401
    assert res.json()["error"]["code"] == "TOKEN_EXPIRED"


def test_student_role_is_forbidden(client: TestClient, student_token: str) -> None:
    res = client.post(
        "/api/v1/sessions",
        headers={"Authorization": f"Bearer {student_token}"},
        json={"purpose": "diagnostic"},
    )
    assert res.status_code == 403
    assert res.json()["error"]["code"] == "FORBIDDEN_ROLE"


def test_cross_tenant_session_creation_and_access_blocked(
    client: TestClient,
    inst_a_admin_token: str,
    inst_b_admin_token: str,
) -> None:
    # Inst A cannot create session for Inst B
    deny_create = client.post(
        "/api/v1/sessions",
        headers={"Authorization": f"Bearer {inst_a_admin_token}"},
        json={"purpose": "diagnostic", "institute_id": "inst_beta"},
    )
    assert deny_create.status_code == 403
    assert deny_create.json()["error"]["code"] == "CROSS_TENANT_ACCESS_DENIED"

    # Inst A creates its own session
    created = client.post(
        "/api/v1/sessions",
        headers={"Authorization": f"Bearer {inst_a_admin_token}"},
        json={"purpose": "diagnostic"},
    )
    assert created.status_code == 201
    session_id = created.json()["data"]["session_id"]

    # Inst B cannot read or delete Inst A's session
    assert (
        client.get(
            f"/api/v1/sessions/{session_id}",
            headers={"Authorization": f"Bearer {inst_b_admin_token}"},
        ).status_code
        == 403
    )
    assert (
        client.delete(
            f"/api/v1/sessions/{session_id}",
            headers={"Authorization": f"Bearer {inst_b_admin_token}"},
        ).status_code
        == 403
    )


def test_staff_cannot_access_other_users_session(
    client: TestClient,
    inst_a_admin_token: str,
    inst_a_staff_token: str,
) -> None:
    created = client.post(
        "/api/v1/sessions",
        headers={"Authorization": f"Bearer {inst_a_admin_token}"},
        json={"purpose": "diagnostic"},
    )
    session_id = created.json()["data"]["session_id"]

    res = client.get(
        f"/api/v1/sessions/{session_id}",
        headers={"Authorization": f"Bearer {inst_a_staff_token}"},
    )
    assert res.status_code == 403
    assert res.json()["error"]["code"] == "SESSION_OWNERSHIP_REQUIRED"
