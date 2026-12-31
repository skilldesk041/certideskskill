"""Text-to-Speech (TTS) provider protocol and typed contracts."""

from __future__ import annotations

from typing import Protocol, runtime_checkable

from pydantic import BaseModel


class SynthesisResult(BaseModel):
    audio_bytes: bytes
    content_type: str = "audio/wav"
    sample_rate_hz: int = 16000
    duration_ms: int | None = None
    provider: str


@runtime_checkable
class TTSProvider(Protocol):
    name: str

    @property
    def is_available(self) -> bool: ...

    async def health_check(self) -> dict[str, object]: ...

    async def synthesize(
        self,
        text: str,
        *,
        voice_id: str | None = None,
        language: str = "en-IN",
    ) -> SynthesisResult: ...
