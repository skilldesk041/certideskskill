"""End-to-end Phase 08 consent-based fee reminder automation sandbox tests."""

from __future__ import annotations

from app.core.config import Settings
from app.core.security import create_dev_token
from app.main import create_app
from app.models.automation import SyntheticFeeCandidate
from app.services.automation.suppression import evaluate_suppression
from fastapi.testclient import TestClient

from tests.conftest import TEST_DEV_SECRET


def _client_and_headers() -> tuple[TestClient, dict[str, str], dict[str, str]]:
    settings = Settings(
        voice_ai_env="test",
        voice_ai_dev_auth_enabled=True,
        voice_ai_dev_auth_secret=TEST_DEV_SECRET,
        voice_ai_outbound_calling_enabled=False,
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
    return client, {"Authorization": f"Bearer {tok_a}"}, {"Authorization": f"Bearer {tok_b}"}


def test_suppression_engine_enforces_all_mandatory_rules() -> None:
    # Fail closed on missing record
    assert evaluate_suppression(None).fail_closed is True
    assert evaluate_suppression(None).suppressed is True

    base = SyntheticFeeCandidate(
        student_ref="S1",
        institute_id="inst_alpha",
        display_name="Test",
        overdue_paise=100000,
        remaining_paise=100000,
    )
    assert evaluate_suppression(base, current_hour_local=12).suppressed is False
    assert "restricted_hours" in evaluate_suppression(base, current_hour_local=22).categories
    assert "emergency_stop" in evaluate_suppression(base, emergency_stop_active=True).categories
    assert "duplicate_reminder" in evaluate_suppression(base, duplicate_job_exists=True).categories
    assert (
        "opt_out"
        in evaluate_suppression(base.model_copy(update={"opted_out": True})).categories
    )
    assert (
        "wrong_number"
        in evaluate_suppression(base.model_copy(update={"wrong_number": True})).categories
    )
    assert (
        "consent_missing"
        in evaluate_suppression(base.model_copy(update={"consent_granted": False})).categories
    )
    assert (
        "minor_protection"
        in evaluate_suppression(
            base.model_copy(update={"is_minor": True, "has_authorized_adult": False})
        ).categories
    )
    assert (
        "already_paid"
        in evaluate_suppression(
            base.model_copy(update={"overdue_paise": 0, "remaining_paise": 0})
        ).categories
    )
    assert (
        "fee_dispute"
        in evaluate_suppression(base.model_copy(update={"has_dispute": True})).categories
    )
    assert (
        "pending_payment_verification"
        in evaluate_suppression(
            base.model_copy(update={"pending_payment_verification": True})
        ).categories
    )
    assert (
        "frequency_limit"
        in evaluate_suppression(base.model_copy(update={"reminders_last_7_days": 2})).categories
    )


def test_end_to_end_sandbox_automation_workflow() -> None:
    client, headers_a, headers_b = _client_and_headers()

    assert client.get("/api/v1/automation/overview").status_code == 401

    # 1. Create and validate automation rule
    r_res = client.post(
        "/api/v1/automation/rules",
        headers=headers_a,
        json={"name": "Overdue Reminder Rule", "trigger": "fee_overdue"},
    )
    assert r_res.status_code == 201
    assert r_res.json()["data"]["requires_human_approval"] is True
    assert client.post("/api/v1/automation/rules/validate", headers=headers_a).json()["data"]["valid"] is True

    # 2. Create draft campaign & preview eligibility
    c_res = client.post(
        "/api/v1/automation/campaigns",
        headers=headers_a,
        json={"name": "January Overdue Sandbox"},
    )
    assert c_res.status_code == 201
    cid = c_res.json()["data"]["campaign_id"]
    assert c_res.json()["data"]["execution_mode"] == "sandbox"
    assert c_res.json()["data"]["outbound_calling_enabled"] is False

    # Cross-tenant access blocked
    assert client.get(f"/api/v1/automation/campaigns/{cid}/preview", headers=headers_b).status_code == 403

    preview = client.get(f"/api/v1/automation/campaigns/{cid}/preview", headers=headers_a).json()["data"]
    assert preview["total_evaluated"] == 7
    assert preview["eligible_count"] == 1
    assert preview["excluded_count"] == 6
    assert "opt_out" in preview["exclusions_by_category"]
    assert "consent_missing" in preview["exclusions_by_category"]

    # 3. Submit -> Approve -> Schedule -> Create job
    assert (
        client.post(f"/api/v1/automation/campaigns/{cid}/action", headers=headers_a, json={"action": "submit"})
        .json()["data"]["state"]
        == "REVIEW_REQUIRED"
    )
    assert (
        client.post(f"/api/v1/automation/campaigns/{cid}/action", headers=headers_a, json={"action": "approve"})
        .json()["data"]["state"]
        == "APPROVED"
    )
    assert (
        client.post(f"/api/v1/automation/campaigns/{cid}/action", headers=headers_a, json={"action": "schedule"})
        .json()["data"]["state"]
        == "SCHEDULED"
    )
    jobs = client.get("/api/v1/automation/jobs", headers=headers_a).json()["data"]
    assert len(jobs) == 1
    assert jobs[0]["state"] == "SCHEDULED"

    # 4. Create payment promise -> partial payment -> full payment cancels obsolete job!
    prm = client.post(
        "/api/v1/automation/promises",
        headers=headers_a,
        json={
            "student_ref": "STU-AUTO-001",
            "promised_amount_paise": 1200000,
            "promised_date_iso": "2027-01-10",
        },
    ).json()["data"]
    assert prm["status"] == "pending_review"

    reval_partial = client.post(
        "/api/v1/automation/payments/revalidate",
        headers=headers_a,
        json={"student_ref": "STU-AUTO-001", "verified_paid_amount_paise": 500000},
    ).json()["data"]
    assert reval_partial["new_overdue_paise"] == 0
    assert reval_partial["new_remaining_paise"] == 700000
    assert reval_partial["cancelled_jobs"] == []

    reval_full = client.post(
        "/api/v1/automation/payments/revalidate",
        headers=headers_a,
        json={"student_ref": "STU-AUTO-001", "verified_paid_amount_paise": 700000},
    ).json()["data"]
    assert reval_full["new_remaining_paise"] == 0
    assert len(reval_full["cancelled_jobs"]) == 1

    # 5. Process conversation outcome (opt-out & dispute)
    out = client.post(
        "/api/v1/automation/outcomes/process",
        headers=headers_a,
        json={"student_ref": "STU-AUTO-001", "outcome": "fee_dispute"},
    ).json()["data"]
    assert "escalated_dispute" in out["actions"]

    # 6. Emergency stop halts sandbox execution
    assert (
        client.post("/api/v1/automation/emergency-stop?active=true", headers=headers_a)
        .json()["data"]["emergency_stop_active"]
        is True
    )
    notifs = client.get("/api/v1/automation/notifications", headers=headers_a).json()["data"]
    assert any(n["category"] == "emergency_stop" for n in notifs)
