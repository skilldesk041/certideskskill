"""TTS metrics collector, cancellation registry, and provider builder."""

from __future__ import annotations

import asyncio
from dataclasses import dataclass, field

from app.core.config import Settings
from app.engines.tts.base import SynthesisResult, TTSProvider
from app.engines.tts.cache import StaticPhraseAudioCache
from app.engines.tts.pronunciation import PronunciationRegistry
from app.engines.tts.providers import (
    AzureSpeechTTSProvider,
    ElevenLabsTTSProvider,
    OpenAITTSProvider,
    PiperLocalTTSProvider,
    SarvamTTSProvider,
)
from app.providers.unavailable import UnavailableTTSProvider


@dataclass
class TTSMetricsCollector:
    """In-memory aggregate TTS usage & cache metrics (zero Firestore writes)."""

    requests_total: int = 0
    requests_succeeded: int = 0
    requests_failed: int = 0
    requests_cancelled: int = 0
    characters_synthesized: int = 0
    total_audio_seconds: float = 0.0
    total_processing_ms: float = 0.0
    estimated_cost_usd: float = 0.0
    _lock: asyncio.Lock = field(default_factory=asyncio.Lock)

    async def record_success(self, result: SynthesisResult) -> None:
        async with self._lock:
            self.requests_total += 1
            self.requests_succeeded += 1
            self.characters_synthesized += result.characters
            self.total_audio_seconds += (result.duration_ms or 0) / 1000.0
            self.total_processing_ms += result.processing_duration_ms or 0.0
            self.estimated_cost_usd += result.estimated_cost_usd

    async def record_failure(self) -> None:
        async with self._lock:
            self.requests_total += 1
            self.requests_failed += 1

    async def record_cancellation(self) -> None:
        async with self._lock:
            self.requests_cancelled += 1

    async def snapshot(self, cache: StaticPhraseAudioCache) -> dict[str, object]:
        async with self._lock:
            return {
                "requests_total": self.requests_total,
                "requests_succeeded": self.requests_succeeded,
                "requests_failed": self.requests_failed,
                "requests_cancelled": self.requests_cancelled,
                "characters_synthesized": self.characters_synthesized,
                "total_audio_seconds": round(self.total_audio_seconds, 3),
                "total_processing_ms": round(self.total_processing_ms, 2),
                "estimated_cost_usd": round(self.estimated_cost_usd, 6),
                "cost_is_estimate": True,
                "cache": cache.stats(),
            }


class TTSServiceManager:
    """Owns TTS providers, cache, tenant pronunciation dictionaries, and cancellation tokens."""

    def __init__(self, settings: Settings) -> None:
        self._settings = settings
        self.providers: dict[str, TTSProvider] = {
            "piper": PiperLocalTTSProvider(
                model_path=settings.voice_ai_piper_model_path,
                max_concurrency=settings.voice_ai_tts_max_concurrency,
                timeout_seconds=settings.voice_ai_tts_timeout_seconds,
            ),
            "sarvam": SarvamTTSProvider(
                api_key=settings.sarvam_api_key,
                model=settings.sarvam_tts_model,
                allow_paid_api=settings.voice_ai_tts_allow_paid_api,
                timeout_seconds=settings.voice_ai_tts_timeout_seconds,
            ),
            "openai_tts": OpenAITTSProvider(
                api_key=settings.openai_api_key,
                base_url=settings.openai_compat_base_url,
                model=settings.openai_tts_model,
                allow_paid_api=settings.voice_ai_tts_allow_paid_api,
                timeout_seconds=settings.voice_ai_tts_timeout_seconds,
            ),
            "elevenlabs": ElevenLabsTTSProvider(
                api_key=settings.elevenlabs_api_key,
                model=settings.elevenlabs_model,
                default_voice_id=settings.elevenlabs_voice_id,
                allow_paid_api=settings.voice_ai_tts_allow_paid_api,
                timeout_seconds=settings.voice_ai_tts_timeout_seconds,
            ),
            "azure_speech": AzureSpeechTTSProvider(
                api_key=settings.azure_speech_key,
                region=settings.azure_speech_region,
                allow_paid_api=settings.voice_ai_tts_allow_paid_api,
                timeout_seconds=settings.voice_ai_tts_timeout_seconds,
            ),
        }
        self.cache = StaticPhraseAudioCache(
            max_entries=settings.voice_ai_tts_cache_max_entries,
            ttl_seconds=settings.voice_ai_tts_cache_ttl_seconds,
        )
        self.pronunciation = PronunciationRegistry()
        self.metrics = TTSMetricsCollector()
        self._cancel_tokens: dict[str, asyncio.Event] = {}

    def get_provider(self, name: str | None = None) -> TTSProvider:
        target = (name or self._settings.voice_ai_tts_provider or "none").strip().lower()
        if target in self.providers:
            return self.providers[target]
        reason = (
            "No TTS provider configured."
            if target == "none"
            else f"TTS adapter '{target}' is not registered."
        )
        return UnavailableTTSProvider(configured_name=target, reason=reason)

    def register_cancel_token(self, session_id: str) -> asyncio.Event:
        ev = asyncio.Event()
        self._cancel_tokens[session_id] = ev
        return ev

    async def cancel_session(self, session_id: str) -> bool:
        ev = self._cancel_tokens.pop(session_id, None)
        if ev is None:
            return False
        ev.set()
        await self.metrics.record_cancellation()
        return True
