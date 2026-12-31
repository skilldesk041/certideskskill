"""Text-to-Speech (TTS) provider protocols, voice configs, and streaming contracts."""

from __future__ import annotations

from collections.abc import AsyncIterator
from typing import Literal, Protocol, runtime_checkable

from pydantic import BaseModel, Field

OutputAudioFormat = Literal["wav", "pcm16", "mp3", "opus"]


class VoiceInfo(BaseModel):
    voice_id: str
    name: str
    provider: str
    languages: list[str]
    gender: str | None = None
    is_local: bool = False
    is_paid: bool = False
    pricing_usd_per_1k_chars: float | None = None
    supports_streaming_native: bool = False
    supported_styles: list[str] = Field(default_factory=list)
    supports_pitch: bool = False
    notes: str | None = None


class VoiceConfig(BaseModel):
    voice_id: str | None = None
    language: str = Field(default="hinglish", max_length=16)
    speed: float = Field(default=1.0, ge=0.5, le=2.0)
    pitch: float = Field(default=0.0, ge=-10.0, le=10.0)
    volume: float = Field(default=1.0, ge=0.1, le=2.0)
    pause_ms: int = Field(default=250, ge=0, le=2000)
    style: str | None = Field(default=None, max_length=32)
    stability: float | None = Field(default=None, ge=0.0, le=1.0)
    expressiveness: float | None = Field(default=None, ge=0.0, le=1.0)
    output_format: OutputAudioFormat = "wav"
    sample_rate_hz: int = Field(default=16000, ge=8000, le=48000)


class SynthesisChunk(BaseModel):
    seq: int
    audio_bytes: bytes
    content_type: str = "audio/wav"
    sample_rate_hz: int = 16000
    duration_ms: int | None = None
    is_final: bool = False
    sentence_text: str | None = None


class SynthesisResult(BaseModel):
    audio_bytes: bytes
    content_type: str = "audio/wav"
    sample_rate_hz: int = 16000
    duration_ms: int | None = None
    provider: str
    model: str | None = None
    voice_id: str | None = None
    language: str | None = None
    raw_text: str | None = None
    normalized_text: str | None = None
    characters: int = 0
    processing_duration_ms: float | None = None
    time_to_first_audio_ms: float | None = None
    real_time_factor: float | None = None
    cache_hit: bool = False
    is_streaming_native: bool = False
    estimated_cost_usd: float = 0.0
    cost_is_estimate: bool = True
    financial_verification_required: bool = True


@runtime_checkable
class TTSProvider(Protocol):
    name: str

    @property
    def is_available(self) -> bool: ...

    async def health_check(self) -> dict[str, object]: ...

    async def list_voices(self) -> list[VoiceInfo]: ...

    async def synthesize(
        self,
        text: str,
        *,
        voice_id: str | None = None,
        language: str = "en-IN",
        config: VoiceConfig | None = None,
    ) -> SynthesisResult: ...


@runtime_checkable
class StreamingTTSProvider(Protocol):
    def stream_synthesize(
        self,
        text: str,
        *,
        config: VoiceConfig,
    ) -> AsyncIterator[SynthesisChunk]: ...
