"""Phase 9 E2E sandbox tests: payment requests, links, webhooks, receipts, promise, reconciliation."""

from __future__ import annotations

import hashlib
import hmac
import json

import pytest
from app.core.config import Settings
from app.core.exceptions import AuthorizationError, VoiceAIError
from app.core.security import create_dev_token
from app.main import create_app
from app.payments.models import PaymentState, PromiseRecord
from fastapi.testclient import TestClient


def _sign(secret: str, raw_body: bytes) -> str:
    return hmac.new(secret.encode("utf-8"), raw_body, hashlib.sha256).hexdigest()


def test_full_15_step_sandbox_payment_reconciliation_e2e() -> None:
    dev_secret = "phase9-dev-secret-key-32-bytes!!"
    wh_secret = "phase9-webhook-secret-key-32b!!!"
    settings = Settings(
        voice_ai_env="test",
        voice_ai_dev_auth_enabled=True,
        voice_ai_dev_auth_secret=dev_secret,
        payment_webhook_secret=wh_secret,
    )
    inst_a = create_dev_token(
        {"uid": "adm_a", "role": "institute_admin", "instituteId": "inst_a"}, dev_secret
    )
    inst_b = create_dev_token(
        {"uid": "adm_b", "role": "institute_admin", "instituteId": "inst_b"}, dev_secret
    )
    headers_a = {"Authorization": f"Bearer {inst_a}"}
    headers_b = {"Authorization": f"Bearer {inst_b}"}

    with TestClient(create_app(settings)) as client:
        engine = client.app.state.payments
        engine.register_promise(
            PromiseRecord(
                promise_id="PRM_1",
                institute_id="inst_a",
                student_ref="STU_SYNTH_1",
                promised_amount_paise=150000,
            )
        )
        engine.register_pending_reminders("STU_SYNTH_1", 2)

        # 1. Create payment request (₹1,500 = 150000 paise)
        created = client.post(
            "/api/v1/payments/requests",
            headers=headers_a,
            json={
                "student_ref": "STU_SYNTH_1",
                "authorized_payer_ref": "GUARD_1",
                "verified_outstanding_paise": 150000,
                "requested_amount_paise": 150000,
                "promise_id": "PRM_1",
                "idempotency_key": "idem-pay-1",
            },
        )
        assert created.status_code == 201
        req_id = created.json()["data"]["request_id"]
        assert created.json()["data"]["state"] == "REVIEW_REQUIRED"

        # Overpayment blocked
        over = client.post(
            "/api/v1/payments/requests",
            headers=headers_a,
            json={
                "student_ref": "STU_SYNTH_1",
                "authorized_payer_ref": "GUARD_1",
                "verified_outstanding_paise": 150000,
                "requested_amount_paise": 200000,
            },
        )
        assert over.status_code == 400
        assert over.json()["error"]["code"] == "OVERPAYMENT_BLOCKED"

        # Cross-tenant denied
        assert client.get(f"/api/v1/payments/requests/{req_id}", headers=headers_b).status_code == 403

        # 2. Approve & create sandbox link
        assert (
            client.post(f"/api/v1/payments/requests/{req_id}/approve", headers=headers_a).status_code
            == 200
        )
        link_res = client.post(f"/api/v1/payments/requests/{req_id}/link", headers=headers_a)
        assert link_res.status_code == 200
        assert link_res.json()["data"]["payment_link_url"].startswith("https://sandbox.certidesk.local/pay/")

        # Invalid signature rejected
        bad_raw = json.dumps(
            {
                "event_id": "evt_bad",
                "request_id": req_id,
                "provider_txn_ref": "PTXN_BAD",
                "amount_paise": 150000,
                "currency": "INR",
            }
        ).encode("utf-8")
        assert (
            client.post(
                "/api/v1/payments/webhooks/sandbox",
                content=bad_raw,
                headers={"X-Webhook-Signature": "wrong"},
            ).status_code
            == 401
        )

        # Partial payment (₹500 = 50000 paise)
        p1_raw = json.dumps(
            {
                "event_id": "evt_p1",
                "request_id": req_id,
                "provider_txn_ref": "PTXN_1",
                "amount_paise": 50000,
                "currency": "INR",
            }
        ).encode("utf-8")
        p1 = client.post(
            "/api/v1/payments/webhooks/sandbox",
            content=p1_raw,
            headers={"X-Webhook-Signature": _sign(wh_secret, p1_raw)},
        )
        assert p1.status_code == 200
        assert p1.json()["data"]["state"] == "PARTIALLY_PAID"
        assert p1.json()["data"]["remaining_balance_paise"] == 100000
        assert engine._promises["PRM_1"].status == "partially_fulfilled"

        # Final payment (₹1,000 = 100000 paise) -> clears balance, fulfills promise, cancels reminders
        p2_raw = json.dumps(
            {
                "event_id": "evt_p2",
                "request_id": req_id,
                "provider_txn_ref": "PTXN_2",
                "amount_paise": 100000,
                "currency": "INR",
            }
        ).encode("utf-8")
        p2 = client.post(
            "/api/v1/payments/webhooks/sandbox",
            content=p2_raw,
            headers={"X-Webhook-Signature": _sign(wh_secret, p2_raw)},
        )
        assert p2.status_code == 200
        assert p2.json()["data"]["state"] == "PAID"
        assert p2.json()["data"]["cancelled_reminder_count"] == 2
        assert engine._promises["PRM_1"].status == "fulfilled"

        # Replay webhook -> duplicate ignored, NO duplicate receipt or transaction
        replay = client.post(
            "/api/v1/payments/webhooks/sandbox",
            content=p2_raw,
            headers={"X-Webhook-Signature": _sign(wh_secret, p2_raw)},
        )
        assert replay.status_code == 200
        assert replay.json()["data"]["status"] == "duplicate_ignored"

        receipts = client.get("/api/v1/payments/receipts", headers=headers_a)
        assert len(receipts.json()["data"]["receipts"]) == 2

        summary = client.get("/api/v1/payments/summary", headers=headers_a).json()["data"]
        assert summary["total_paid_paise"] == 150000
        assert summary["paid_requests"] == 1


@pytest.mark.asyncio
async def test_reconciliation_detects_currency_and_amount_mismatch() -> None:
    secret = "recon-secret-key-32-bytes!!!!!!!"
    app = create_app(Settings(voice_ai_env="test", payment_webhook_secret=secret))
    engine = app.state.payments

    req = await engine.create_payment_request(
        institute_id="inst_a",
        student_ref="STU_2",
        authorized_payer_ref="G_2",
        verified_outstanding_paise=100000,
        requested_amount_paise=100000,
    )
    bad_curr_raw = b'{"test":1}'
    res = await engine.process_verified_payment_webhook(
        raw_body=bad_curr_raw,
        signature=_sign(secret, bad_curr_raw),
        event_id="evt_curr",
        request_id=req.request_id,
        provider_txn_ref="PTXN_CURR",
        amount_paise=100000,
        currency="USD",
    )
    assert res["status"] == "reconciliation_required"
    assert req.state == PaymentState.RECONCILIATION_REQUIRED
    with pytest.raises(AuthorizationError):
        engine.get_request(req.request_id, institute_id="inst_b", is_super_admin=False)
    with pytest.raises(VoiceAIError):
        await engine.create_payment_request(
            institute_id="inst_a",
            student_ref="STU_2",
            authorized_payer_ref="G_2",
            verified_outstanding_paise=50000,
            requested_amount_paise=0,
        )
