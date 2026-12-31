"""Configuration validation and safety invariant tests."""

from __future__ import annotations

import pytest
from app.core.config import Settings
from pydantic import ValidationError


def test_default_config_disables_feature_and_outbound() -> None:
    cfg = Settings(voice_ai_env="test")
    assert cfg.voice_ai_feature_enabled is False
    assert cfg.voice_ai_outbound_calling_enabled is False
    assert cfg.voice_ai_dev_auth_enabled is False
    assert cfg.voice_ai_stt_provider == "none"
    assert cfg.voice_ai_tts_provider == "none"
    assert cfg.voice_ai_llm_provider == "none"
    assert cfg.voice_ai_vad_provider == "none"
    assert cfg.voice_ai_telephony_provider == "none"


def test_production_rejects_dev_auth() -> None:
    with pytest.raises(ValidationError, match="cannot be true in production"):
        Settings(
            voice_ai_env="production",
            voice_ai_dev_auth_enabled=True,
            voice_ai_dev_auth_secret="a" * 24,
        )


def test_dev_auth_requires_strong_secret() -> None:
    with pytest.raises(ValidationError, match="at least 16 characters"):
        Settings(
            voice_ai_env="development",
            voice_ai_dev_auth_enabled=True,
            voice_ai_dev_auth_secret="too-short",
        )


def test_per_institute_limit_cannot_exceed_global() -> None:
    with pytest.raises(ValidationError, match="cannot exceed global"):
        Settings(
            voice_ai_env="test",
            voice_ai_max_concurrent_sessions=2,
            voice_ai_max_concurrent_sessions_per_institute=5,
        )


def test_safe_public_summary_excludes_secrets() -> None:
    cfg = Settings(
        voice_ai_env="test",
        voice_ai_dev_auth_enabled=True,
        voice_ai_dev_auth_secret="super-secret-value-123456",
        firebase_private_key="-----BEGIN PRIVATE KEY-----\nSECRET\n-----END PRIVATE KEY-----",
    )
    summary = str(cfg.safe_public_summary())
    assert "super-secret-value-123456" not in summary
    assert "BEGIN PRIVATE KEY" not in summary
