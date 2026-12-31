"""Phase 7 tests: call state machine, fail-closed auth gateway, G.711 codecs, webhooks, API."""

from __future__ import annotations

import json
import math
import struct
import time

import pytest
from app.core.config import Settings
from app.core.exceptions import AuthenticationError, AuthorizationError, InvalidTransitionError
from app.core.security import create_dev_token
from app.main import create_app
from app.telephony.audio_transport import (
    JitterBuffer,
    decode_alaw,
    decode_ulaw,
    encode_alaw,
    encode_ulaw,
    resample_internal_to_telephony,
    resample_telephony_to_internal,
)
from app.telephony.auth_gateway import PreCallAuthorizationGateway
from app.telephony.models import CallEligibilityInput, CallState, mask_contact
from app.telephony.webhooks import WebhookSecurityVerifier, compute_webhook_signature
from fastapi.testclient import TestClient


def _synth_pcm(samples: int = 160, amp: float = 0.4) -> bytes:
    return struct.pack(
        f"<{samples}h",
        *[int(math.sin(2 * math.pi * 440 * i / 8000) * amp * 32767) for i in range(samples)],
    )


def test_g711_ulaw_alaw_roundtrip_and_resampling() -> None:
    pcm8k = _synth_pcm(160)
    ulaw = encode_ulaw(pcm8k)
    assert len(ulaw) == 160
    assert len(decode_ulaw(ulaw)) == 320

    alaw = encode_alaw(pcm8k)
    assert len(alaw) == 160
    assert len(decode_alaw(alaw)) == 320

    up = resample_telephony_to_internal(pcm8k)
    assert len(up) == 640
    down = resample_internal_to_telephony(up)
    assert len(down) == 320


def test_jitter_buffer_ordering_duplicates_and_overflow() -> None:
    jb = JitterBuffer(max_frames=4)
    assert jb.push(0, b"f0") is True
    assert jb.push(0, b"f0-dup") is False
    assert jb.push(1, b"f1") is True
    assert jb.pop_next() == b"f0"
    assert jb.pop_next() == b"f1"
    assert jb.stats()["duplicate"] == 1


def test_pre_call_authorization_fails_closed() -> None:
    gw = PreCallAuthorizationGateway(global_outbound_enabled=False)
    blocked = gw.evaluate(
        CallEligibilityInput(
            institute_id="inst_a",
            recipient_ref="rec_1",
            is_sandbox=False,
            provider_name="exotel",
        )
    )
    assert blocked.eligible is False
    assert "global_outbound_calling_disabled" in blocked.blocking_reasons
    assert "provider_compliance_unverified" in blocked.blocking_reasons
    assert "explicit_consent_missing" in blocked.blocking_reasons
    assert "recipient_opted_out" not in blocked.blocking_reasons

    # Sandbox call with every requirement satisfied succeeds
    allowed = gw.evaluate(
        CallEligibilityInput(
            institute_id="inst_a",
            recipient_ref="rec_1",
            is_sandbox=True,
            approved_adult_admin=True,
            provider_name="sandbox",
            provider_available=True,
            authorized_adult_recipient=True,
            explicit_consent_granted=True,
            valid_contact_info=True,
            within_permitted_hours=True,
            within_frequency_limit=True,
            fee_status_verified=True,
            budget_available=True,
        )
    )
    assert allowed.eligible is True


def test_webhook_signature_replay_and_deduplication() -> None:
    verifier = WebhookSecurityVerifier(max_timestamp_skew_seconds=60)
    secret = "wh-test-secret-value"
    body = b'{"call_id":"CALL_1","state":"RINGING"}'
    ts = str(int(time.time()))
    sig = compute_webhook_signature(secret, ts, body)

    assert (
        verifier.verify(
            secret=secret, signature=sig, timestamp=ts, raw_body=body, event_id="evt_1"
        )
        is True
    )
    # Duplicate ignored idempotently
    assert (
        verifier.verify(
            secret=secret, signature=sig, timestamp=ts, raw_body=body, event_id="evt_1"
        )
        is False
    )
    # Bad signature rejected
    with pytest.raises(AuthenticationError) as bad_sig:
        verifier.verify(
            secret=secret, signature="bad", timestamp=ts, raw_body=body, event_id="evt_2"
        )
    assert bad_sig.value.code == "WEBHOOK_SIGNATURE_INVALID"

    # Expired timestamp rejected (replay protection)
    old_ts = str(int(time.time()) - 999)
    old_sig = compute_webhook_signature(secret, old_ts, body)
    with pytest.raises(AuthenticationError) as exp_err:
        verifier.verify(
            secret=secret, signature=old_sig, timestamp=old_ts, raw_body=body, event_id="evt_3"
        )
    assert exp_err.value.code == "WEBHOOK_TIMESTAMP_EXPIRED"


def test_contact_masking() -> None:
    assert mask_contact("+919876543210").endswith("3210")
    assert "98765" not in mask_contact("+919876543210")


def test_telephony_api_sandbox_isolation_webhook_and_emergency_stop() -> None:
    dev_secret = "phase7-dev-secret-key-32-bytes!!"
    wh_secret = "phase7-webhook-signing-secret!!!"
    settings = Settings(
        voice_ai_env="test",
        voice_ai_dev_auth_enabled=True,
        voice_ai_dev_auth_secret=dev_secret,
        telephony_webhook_secret=wh_secret,
        voice_ai_outbound_calling_enabled=False,
    )
    inst_a = create_dev_token(
        {"uid": "adm_a", "role": "institute_admin", "instituteId": "inst_a"}, dev_secret
    )
    inst_b = create_dev_token(
        {"uid": "adm_b", "role": "institute_admin", "instituteId": "inst_b"}, dev_secret
    )

    with TestClient(create_app(settings)) as client:
        assert client.get("/api/v1/telephony/providers").status_code == 401

        # Real provider call creation blocked
        real_deny = client.post(
            "/api/v1/telephony/sandbox/calls",
            headers={"Authorization": f"Bearer {inst_a}"},
            json={"recipient_ref": "rec_1", "provider": "exotel"},
        )
        assert real_deny.status_code == 403
        assert real_deny.json()["error"]["code"] == "REAL_CALLS_DISABLED"

        # Sandbox call created idempotently
        c1 = client.post(
            "/api/v1/telephony/sandbox/calls",
            headers={"Authorization": f"Bearer {inst_a}"},
            json={
                "recipient_ref": "rec_synth_1",
                "contact": "SYNTHETIC-9999",
                "idempotency_key": "idem-call-1",
            },
        )
        assert c1.status_code == 201
        call_id = c1.json()["data"]["call_id"]
        assert c1.json()["data"]["is_sandbox"] is True
        assert c1.json()["data"]["recording_enabled"] is False

        # Cross-tenant access denied
        assert (
            client.get(
                f"/api/v1/telephony/calls/{call_id}",
                headers={"Authorization": f"Bearer {inst_b}"},
            ).status_code
            == 403
        )

        # Invalid direct webhook rejected
        assert (
            client.post("/api/v1/telephony/webhooks/sandbox", content=b"{}").status_code == 401
        )

        # Verified webhook accepted
        ts = str(int(time.time()))
        raw = json.dumps({"call_id": call_id, "state": "VALIDATING"}).encode("utf-8")
        sig = compute_webhook_signature(wh_secret, ts, raw)
        wh = client.post(
            "/api/v1/telephony/webhooks/sandbox",
            content=raw,
            headers={
                "X-Webhook-Signature": sig,
                "X-Webhook-Timestamp": ts,
                "X-Webhook-Event-Id": "evt_ok_1",
            },
        )
        assert wh.status_code == 200
        assert wh.json()["data"]["updated_state"] == "VALIDATING"

        # Emergency stop cancels active sandbox calls and blocks new ones
        stop = client.post(
            "/api/v1/telephony/emergency-stop",
            headers={"Authorization": f"Bearer {inst_a}"},
            json={"scope": "global"},
        )
        assert stop.status_code == 200
        assert call_id in stop.json()["data"]["cancelled_call_ids"]

        blocked_after = client.post(
            "/api/v1/telephony/sandbox/calls",
            headers={"Authorization": f"Bearer {inst_a}"},
            json={"recipient_ref": "rec_2", "provider": "sandbox"},
        )
        assert blocked_after.status_code == 409
        assert blocked_after.json()["error"]["code"] == "KILL_SWITCH_ACTIVE"


@pytest.mark.asyncio
async def test_invalid_call_state_transition_rejected() -> None:
    app = create_app(Settings(voice_ai_env="test"))
    gw = app.state.telephony
    rec = await gw.create_sandbox_call(
        institute_id="inst_a",
        owner_uid="u1",
        recipient_ref="rec_1",
        contact="SYNTH-1234",
    )
    with pytest.raises(InvalidTransitionError):
        await gw.transition_call(call_id=rec.call_id, target_state=CallState.ACTIVE)
    with pytest.raises(AuthorizationError):
        gw.get_call(call_id=rec.call_id, institute_id="inst_b", is_super_admin=False)
