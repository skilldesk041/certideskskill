"""STT metrics tracker and safe provider registry helpers."""

from __future__ import annotations

import asyncio
from dataclasses import dataclass, field

from app.core.config import Settings
from app.engines.stt.base import STTProvider, TranscriptionResult
from app.engines.stt.faster_whisper_provider import FasterWhisperSTTProvider
from app.engines.stt.openai_whisper_provider import OpenAIWhisperAPIProvider
from app.providers.unavailable import UnavailableSTTProvider


@dataclass
class STTMetricsCollector:
    """In-memory aggregate STT metrics (zero Firestore writes)."""

    requests_total: int = 0
    requests_succeeded: int = 0
    requests_failed: int = 0
    silence_skipped: int = 0
    total_audio_seconds: float = 0.0
    total_processing_ms: float = 0.0
    total_segments: int = 0
    estimated_cost_usd: float = 0.0
    _lock: asyncio.Lock = field(default_factory=asyncio.Lock)

    async def record_success(self, result: TranscriptionResult) -> None:
        async with self._lock:
            self.requests_total += 1
            self.requests_succeeded += 1
            self.total_audio_seconds += result.audio_duration_seconds or 0.0
            self.total_processing_ms += result.processing_duration_ms or 0.0
            self.total_segments += len(result.segments) or (1 if result.text else 0)
            self.estimated_cost_usd += result.estimated_cost_usd

    async def record_failure(self) -> None:
        async with self._lock:
            self.requests_total += 1
            self.requests_failed += 1

    async def record_silence_skip(self) -> None:
        async with self._lock:
            self.silence_skipped += 1

    async def snapshot(self) -> dict[str, object]:
        async with self._lock:
            avg_rtf = (
                round((self.total_processing_ms / 1000.0) / self.total_audio_seconds, 4)
                if self.total_audio_seconds > 0
                else None
            )
            return {
                "requests_total": self.requests_total,
                "requests_succeeded": self.requests_succeeded,
                "requests_failed": self.requests_failed,
                "silence_skipped": self.silence_skipped,
                "total_audio_seconds": round(self.total_audio_seconds, 3),
                "total_processing_ms": round(self.total_processing_ms, 2),
                "total_segments": self.total_segments,
                "average_real_time_factor": avg_rtf,
                "estimated_cost_usd": round(self.estimated_cost_usd, 6),
            }


def build_stt_providers(settings: Settings) -> dict[str, STTProvider]:
    """Instantiate lazy STT provider adapters without loading models or making calls."""
    return {
        "faster_whisper": FasterWhisperSTTProvider(
            model_size=settings.voice_ai_stt_model,
            device=settings.voice_ai_stt_device,
            compute_type=settings.voice_ai_stt_compute_type,
            local_files_only=settings.voice_ai_stt_local_files_only,
            cpu_threads=settings.voice_ai_stt_cpu_threads,
            idle_unload_seconds=settings.voice_ai_stt_idle_unload_seconds,
            max_concurrency=settings.voice_ai_stt_max_concurrency,
            timeout_seconds=settings.voice_ai_stt_timeout_seconds,
        ),
        "openai_whisper_api": OpenAIWhisperAPIProvider(
            api_key=settings.openai_api_key,
            base_url=settings.openai_compat_base_url,
            model=settings.voice_ai_stt_cloud_model,
            allow_paid_api=settings.voice_ai_stt_allow_paid_api,
            timeout_seconds=settings.voice_ai_stt_timeout_seconds,
        ),
    }


def resolve_active_stt_provider(
    settings: Settings,
    providers: dict[str, STTProvider],
) -> STTProvider:
    name = settings.voice_ai_stt_provider
    if name in providers:
        return providers[name]
    reason = (
        "No STT provider configured."
        if name == "none"
        else f"STT adapter '{name}' is not registered."
    )
    return UnavailableSTTProvider(configured_name=name, reason=reason)
