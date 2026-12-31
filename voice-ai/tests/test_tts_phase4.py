"""Phase 4 tests: multilingual TTS normalization, pronunciation, cache, barge-in, API."""

from __future__ import annotations

import pytest
from app.core.exceptions import ProviderUnavailableError, VoiceAIError
from app.engines.tts.barge_in import InterruptionState
from app.engines.tts.base import SynthesisResult, VoiceConfig, VoiceInfo
from app.engines.tts.cache import StaticPhraseAudioCache, build_cache_key, is_safe_to_cache
from app.engines.tts.normalizer import normalize_for_speech, split_sentences
from app.engines.tts.pronunciation import PronunciationRegistry
from app.engines.tts.providers import (
    AzureSpeechTTSProvider,
    ElevenLabsTTSProvider,
    OpenAITTSProvider,
    PiperLocalTTSProvider,
    SarvamTTSProvider,
)
from fastapi.testclient import TestClient


class _DeterministicTTSStub:
    """Deterministic unit-test double for TTS API verification."""

    name = "stub_tts"

    @property
    def is_available(self) -> bool:
        return True

    async def health_check(self) -> dict[str, object]:
        return {"provider": self.name, "available": True, "is_test_double": True}

    async def list_voices(self) -> list[VoiceInfo]:
        return [
            VoiceInfo(
                voice_id="stub-hi-1",
                name="Stub Voice",
                provider=self.name,
                languages=["hi", "en", "hinglish"],
                is_local=True,
                is_paid=False,
            )
        ]

    async def synthesize(
        self,
        text: str,
        *,
        voice_id: str | None = None,
        language: str = "hinglish",
        config: VoiceConfig | None = None,
    ) -> SynthesisResult:
        return SynthesisResult(
            audio_bytes=b"RIFF\x24\x00\x00\x00WAVEfmt ",
            content_type="audio/wav",
            sample_rate_hz=16000,
            duration_ms=500,
            provider=self.name,
            model="synthetic-stub",
            voice_id=voice_id or "stub-hi-1",
            language=language,
            characters=len(text),
            processing_duration_ms=1.2,
            time_to_first_audio_ms=1.2,
            real_time_factor=0.0024,
            estimated_cost_usd=0.0,
        )


def test_multilingual_currency_date_and_abbreviation_normalization() -> None:
    en = normalize_for_speech("Your ₹1,500 ADCA fee is due on 2026-01-15.", language="en")
    assert en.contains_financial_value is True
    assert en.extracted_amounts == ["1500"]
    assert "1500 rupees" in en.normalized_text
    assert "A D C A" in en.normalized_text
    assert "15 January 2026" in en.normalized_text
    assert en.raw_text == "Your ₹1,500 ADCA fee is due on 2026-01-15."

    hi = normalize_for_speech("आपकी ₹500 CCC फीस 05/02/2026 तक जमा करें।", language="hi")
    assert "500 रुपये" in hi.normalized_text
    assert "C C C" in hi.normalized_text
    assert "5 February 2026" in hi.normalized_text

    hinglish = normalize_for_speech("Aapki Rs. 2000 DCA fees pending hai.", language="hinglish")
    assert "2000 rupaye" in hinglish.normalized_text
    assert "D C A" in hinglish.normalized_text

    assert len(split_sentences("Namaste! Aapki fees pending hai. Dhanyavad.")) == 3


def test_pronunciation_dictionary_blocks_financial_mutation_and_isolates_tenants() -> None:
    reg = PronunciationRegistry()
    d_a = reg.set_entry("inst_alpha", "NIELIT", "Nee-lit")
    assert d_a.version == 2
    assert reg.get("inst_beta").entries == {}

    with pytest.raises(VoiceAIError) as exc:
        reg.set_entry("inst_alpha", "500", "50")
    assert exc.value.code == "FINANCIAL_MUTATION_BLOCKED"


def test_audio_cache_blocks_sensitive_phrases_and_tracks_hits() -> None:
    cache = StaticPhraseAudioCache(max_entries=4, ttl_seconds=60)
    assert is_safe_to_cache("Namaste, main CertiDesk AI assistant hoon.") is True
    assert is_safe_to_cache("Aapki ₹500 pending fees hai.") is False
    assert is_safe_to_cache("Aapka balance 1500 rupaye hai.") is False

    cfg = VoiceConfig(language="hinglish")
    key = build_cache_key(
        provider="stub",
        model="m1",
        voice_id="v1",
        language="hinglish",
        normalized_text="Namaste, dhanyavad.",
        config=cfg,
        dictionary_version=1,
    )
    sample = SynthesisResult(audio_bytes=b"abc", provider="stub", characters=19)
    assert cache.put(key, sample, normalized_text="Namaste, dhanyavad.") is True
    assert cache.get(key) is not None
    assert cache.get(key).cache_hit is True  # type: ignore[union-attr]
    assert cache.put(key + "_s", sample, normalized_text="Your fee is 5000 rupees.") is False
    assert cache.stats()["rejected_sensitive"] == 1


def test_barge_in_suppresses_echo_and_cancels_on_genuine_speech() -> None:
    state = InterruptionState(min_speech_ms=200, echo_cooldown_ms=0)
    token = state.begin_playback()
    assert state.evaluate_barge_in(speech_duration_ms=300, is_likely_echo=True) is False
    assert token.is_set() is False
    assert state.evaluate_barge_in(speech_duration_ms=100, is_likely_echo=False) is False
    assert state.evaluate_barge_in(speech_duration_ms=250, is_likely_echo=False) is True
    assert token.is_set() is True
    assert state.interruptions_count == 1


@pytest.mark.asyncio
async def test_all_unconfigured_or_paid_tts_providers_disabled_by_default() -> None:
    for provider in (
        PiperLocalTTSProvider(),
        SarvamTTSProvider(api_key="sk-test", allow_paid_api=False),
        OpenAITTSProvider(api_key="sk-test", allow_paid_api=False),
        ElevenLabsTTSProvider(api_key="sk-test", default_voice_id="v1", allow_paid_api=False),
        AzureSpeechTTSProvider(api_key="k", region="centralindia", allow_paid_api=False),
    ):
        assert provider.is_available is False
        with pytest.raises(ProviderUnavailableError):
            await provider.synthesize("Namaste")


def test_tts_rest_endpoints_preview_synthesize_cache_and_cancel(
    client: TestClient,
    super_admin_token: str,
) -> None:
    headers = {"Authorization": f"Bearer {super_admin_token}"}
    assert client.get("/api/v1/tts/providers").status_code == 401

    caps = client.get("/api/v1/tts/capabilities", headers=headers)
    assert caps.status_code == 200
    assert caps.json()["data"]["paid_api_enabled"] is False
    assert caps.json()["data"]["outbound_calling_enabled"] is False

    preview = client.post(
        "/api/v1/tts/preview",
        headers=headers,
        json={"text": "Your ₹500 ADCA fee is due on 2026-01-15.", "language": "en"},
    )
    assert preview.status_code == 200
    assert "500 rupees" in preview.json()["data"]["normalized_text"]

    # Register stub provider for deterministic synthesis & cache verification
    client.app.state.providers.tts_manager.providers["stub_tts"] = _DeterministicTTSStub()

    first = client.post(
        "/api/v1/tts/synthesize",
        headers=headers,
        json={
            "text": "Namaste, main AI assistant hoon.",
            "provider": "stub_tts",
            "allow_cache": True,
        },
    )
    assert first.status_code == 200
    assert first.json()["data"]["cache_hit"] is False

    second = client.post(
        "/api/v1/tts/synthesize",
        headers=headers,
        json={
            "text": "Namaste, main AI assistant hoon.",
            "provider": "stub_tts",
            "allow_cache": True,
        },
    )
    assert second.status_code == 200
    assert second.json()["data"]["cache_hit"] is True

    client.app.state.providers.tts_manager.register_cancel_token("VS_CANCEL")
    cancel_res = client.post(
        "/api/v1/tts/cancel",
        headers=headers,
        json={"session_id": "VS_CANCEL"},
    )
    assert cancel_res.status_code == 200
    assert cancel_res.json()["data"]["cancelled"] is True
