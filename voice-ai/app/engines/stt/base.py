"""Speech-to-Text (STT) provider protocol and typed multilingual contracts."""

from __future__ import annotations

from typing import Protocol, runtime_checkable

from pydantic import BaseModel, Field


class TranscriptionSegment(BaseModel):
    start_ms: int
    end_ms: int
    text: str
    avg_logprob: float | None = None
    no_speech_prob: float | None = None


class TranscriptionResult(BaseModel):
    text: str
    raw_text: str | None = None
    normalized_text: str | None = None
    language: str | None = None
    language_probability: float | None = None
    confidence: float | None = None
    is_final: bool = True
    is_streaming_native: bool = False
    provider: str
    model: str | None = None
    audio_duration_seconds: float | None = None
    processing_duration_ms: float | None = None
    real_time_factor: float | None = None
    estimated_cost_usd: float = 0.0
    financial_verification_required: bool = True
    segments: list[TranscriptionSegment] = Field(default_factory=list)


@runtime_checkable
class STTProvider(Protocol):
    name: str

    @property
    def is_available(self) -> bool: ...

    async def health_check(self) -> dict[str, object]: ...

    async def transcribe(
        self,
        audio_bytes: bytes,
        *,
        sample_rate_hz: int = 16000,
        language_hint: str | None = None,
    ) -> TranscriptionResult: ...
