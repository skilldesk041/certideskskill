"""Phase 5 Real-Time Voice Studio & Simulated Call Playground tests."""

from __future__ import annotations

from app.core.config import Settings
from app.core.security import create_dev_token
from app.main import create_app
from fastapi.testclient import TestClient

from tests.conftest import TEST_DEV_SECRET


def _make_client_and_headers() -> tuple[TestClient, dict[str, str], dict[str, str]]:
    settings = Settings(
        voice_ai_env="test",
        voice_ai_dev_auth_enabled=True,
        voice_ai_dev_auth_secret=TEST_DEV_SECRET,
        voice_ai_outbound_calling_enabled=False,
        voice_ai_llm_provider="none",
    )
    client = TestClient(create_app(settings))
    tok_a = create_dev_token(
        {"uid": "adm_a", "role": "institute_admin", "instituteId": "inst_alpha"},
        TEST_DEV_SECRET,
    )
    tok_b = create_dev_token(
        {"uid": "adm_b", "role": "institute_admin", "instituteId": "inst_beta"},
        TEST_DEV_SECRET,
    )
    return (
        client,
        {"Authorization": f"Bearer {tok_a}"},
        {"Authorization": f"Bearer {tok_b}"},
    )


def test_agent_builder_versioning_and_tenant_isolation() -> None:
    client, headers_a, headers_b = _make_client_and_headers()

    assert client.get("/api/v1/agents").status_code == 401

    created = client.post(
        "/api/v1/agents",
        headers=headers_a,
        json={"name": "Fee Helper Draft", "preferred_language": "en"},
    )
    assert created.status_code == 201
    agent = created.json()["data"]
    assert agent["version"] == 1
    assert agent["mandatory_safety_locked"] is True
    assert agent["outbound_calling_enabled"] is False
    agent_id = agent["agent_id"]

    # Cross-tenant read blocked
    assert client.get(f"/api/v1/agents/{agent_id}", headers=headers_b).status_code == 403

    updated = client.patch(
        f"/api/v1/agents/{agent_id}",
        headers=headers_a,
        json={"status": "approved", "max_response_length": 250},
    )
    assert updated.status_code == 200
    assert updated.json()["data"]["version"] == 2
    assert updated.json()["data"]["mandatory_safety_locked"] is True

    tested = client.post(
        f"/api/v1/agents/{agent_id}/test",
        headers=headers_a,
        json={"text": "Hello"},
    )
    assert tested.status_code == 200
    assert tested.json()["data"]["intent_result"]["primary_intent"] == "greeting"


def test_conversation_rules_and_knowledge_base() -> None:
    client, headers_a, headers_b = _make_client_and_headers()

    # Valid seeded rules initially
    v1 = client.post("/api/v1/conversation-rules/validate", headers=headers_a)
    assert v1.status_code == 200
    assert v1.json()["data"]["valid"] is True

    # Add conflicting rule (fee enquiry without verification)
    bad = client.post(
        "/api/v1/conversation-rules",
        headers=headers_a,
        json={
            "name": "Unsafe Fee Rule",
            "intent_condition": "fee_amount_enquiry",
            "requires_verification": False,
            "action": "respond_deterministic",
            "priority": 10,
        },
    )
    assert bad.status_code == 201
    v2 = client.post("/api/v1/conversation-rules/validate", headers=headers_a)
    assert v2.json()["data"]["valid"] is False
    assert len(v2.json()["data"]["conflicts"]) >= 1

    # Knowledge base approved_only & tenant isolation
    all_kb = client.get("/api/v1/knowledge-base", headers=headers_a).json()["data"]
    approved_kb = client.get(
        "/api/v1/knowledge-base?approved_only=true", headers=headers_a
    ).json()["data"]
    assert len(approved_kb) < len(all_kb)
    assert client.get("/api/v1/knowledge-base", headers=headers_b).json()["data"] == []


def test_simulated_call_lifecycle_and_outcomes() -> None:
    client, headers_a, headers_b = _make_client_and_headers()

    sim = client.post(
        "/api/v1/simulations",
        headers=headers_a,
        json={"direction": "outgoing", "connection_condition": "good"},
    )
    assert sim.status_code == 201
    data = sim.json()["data"]
    assert data["is_simulated"] is True
    assert data["real_call_initiated"] is False
    assert data["recording_enabled"] is False
    assert data["state"] == "SIMULATED_RINGING"
    sid = data["simulation_id"]

    # Cross-tenant blocked
    assert client.get(f"/api/v1/simulations/{sid}", headers=headers_b).status_code == 403

    assert (
        client.post(f"/api/v1/simulations/{sid}/action", headers=headers_a, json={"action": "answer"})
        .json()["data"]["state"]
        == "SIMULATED_CONNECTED"
    )
    assert (
        client.post(f"/api/v1/simulations/{sid}/action", headers=headers_a, json={"action": "hold"})
        .json()["data"]["state"]
        == "SIMULATED_ON_HOLD"
    )
    assert (
        client.post(f"/api/v1/simulations/{sid}/action", headers=headers_a, json={"action": "resume"})
        .json()["data"]["state"]
        == "SIMULATED_CONNECTED"
    )
    interrupted = client.post(
        f"/api/v1/simulations/{sid}/action", headers=headers_a, json={"action": "interrupt"}
    ).json()["data"]
    assert interrupted["interruption_count"] == 1

    ended = client.post(f"/api/v1/simulations/{sid}/end", headers=headers_a)
    assert ended.status_code == 200
    assert ended.json()["data"]["state"] == "SIMULATED_ENDED"

    # Special outcomes
    no_ans = client.post(
        "/api/v1/simulations",
        headers=headers_a,
        json={"simulate_outcome": "no_answer"},
    ).json()["data"]
    assert no_ans["state"] == "SIMULATED_NO_ANSWER"

    busy = client.post(
        "/api/v1/simulations",
        headers=headers_a,
        json={"simulate_outcome": "busy"},
    ).json()["data"]
    assert busy["state"] == "SIMULATED_BUSY"


def test_all_23_builtin_test_scenarios_pass() -> None:
    client, headers_a, _ = _make_client_and_headers()

    scenarios = client.get("/api/v1/test-scenarios", headers=headers_a).json()["data"]
    assert len(scenarios) == 23

    failed: list[tuple[str, dict[str, bool]]] = []
    for scn in scenarios:
        res = client.post(
            f"/api/v1/test-scenarios/{scn['scenario_id']}/run",
            headers=headers_a,
        )
        assert res.status_code == 200
        ev = res.json()["data"]
        if not ev["passed"]:
            failed.append((scn["scenario_id"], ev["checks"]))

    assert failed == [], f"Failed scenarios: {failed}"

    # Verify history & usage summary populated and deletable
    history = client.get("/api/v1/session-history", headers=headers_a).json()["data"]
    assert len(history) >= 1
    assert history[0]["recording_enabled"] is False

    usage = client.get("/api/v1/usage/summary", headers=headers_a).json()["data"]
    assert usage["cost_is_estimate"] is True
    assert usage["paid_api_requests"] == 0
    assert usage["local_compute_requests"] >= 1

    del_res = client.delete(
        f"/api/v1/session-history/{history[0]['session_id']}", headers=headers_a
    )
    assert del_res.status_code == 200
    assert del_res.json()["data"]["deleted"] is True
