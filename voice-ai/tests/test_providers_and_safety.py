"""Disabled provider, safety policy, and redaction unit tests."""

from __future__ import annotations

from datetime import UTC, datetime

import pytest
from app.core.config import Settings
from app.core.exceptions import ProviderUnavailableError
from app.engines.llm.base import LLMMessage
from app.models.safety import ConsentStatus, SafetyEvaluationRequest
from app.providers.registry import ProviderRegistry
from app.services.safety import DefaultCallingSafetyPolicy
from app.utils.redaction import redact_mapping, redact_string


@pytest.mark.asyncio
async def test_unconfigured_providers_raise_explicit_unavailable() -> None:
    registry = ProviderRegistry(Settings(voice_ai_env="test"))
    with pytest.raises(ProviderUnavailableError):
        await registry.get_stt().transcribe(b"abc")
    with pytest.raises(ProviderUnavailableError):
        await registry.get_tts().synthesize("hello")
    with pytest.raises(ProviderUnavailableError):
        await registry.get_llm().generate([LLMMessage(role="user", content="hi")])
    with pytest.raises(ProviderUnavailableError):
        await registry.get_vad().detect_speech(b"abc")
    with pytest.raises(ProviderUnavailableError):
        await registry.get_telephony().initiate_outbound_call(
            institute_id="inst_1",
            recipient_phone="+919999999999",
            session_id="VS_1",
        )


@pytest.mark.asyncio
async def test_safety_policy_blocks_when_outbound_disabled_or_consent_missing() -> None:
    policy = DefaultCallingSafetyPolicy(outbound_calling_enabled=False)
    result = await policy.evaluate(
        SafetyEvaluationRequest(
            institute_id="inst_alpha",
            recipient_id="rec_01",
            is_authorized_adult_payer=False,
            consent_status=ConsentStatus.UNKNOWN,
            is_opted_out=True,
            payment_already_received=True,
            attempt_count=3,
            max_attempts=3,
            recording_disclosure_ready=False,
            # 12:00 IST on Monday
            evaluated_at=datetime(2026, 1, 5, 6, 30, tzinfo=UTC),
        )
    )
    assert result.allowed is False
    assert result.requires_human_escalation is True
    assert "outbound_calling_disabled" in result.blocking_reasons
    assert "recipient_not_verified_authorized_adult" in result.blocking_reasons
    assert "consent_unknown" in result.blocking_reasons
    assert "recipient_opted_out" in result.blocking_reasons
    assert "payment_already_received" in result.blocking_reasons
    assert "max_retry_attempts_reached" in result.blocking_reasons
    assert "recording_disclosure_missing" in result.blocking_reasons


def test_redaction_strips_tokens_emails_phones_and_secret_keys() -> None:
    sanitized = redact_string("Bearer abc.def.ghi call +91 98765 43210 or john@example.com")
    assert "abc.def.ghi" not in sanitized
    assert "98765" not in sanitized
    assert "john@example.com" not in sanitized

    mapped = redact_mapping({"api_key": "sk-1234", "nested": {"password": "pw", "ok": "yes"}})
    assert mapped["api_key"] == "[REDACTED]"
    assert mapped["nested"]["password"] == "[REDACTED]"
    assert mapped["nested"]["ok"] == "yes"
