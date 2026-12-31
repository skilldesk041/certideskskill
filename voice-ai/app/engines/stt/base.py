"""Speech-to-Text (STT) provider protocol and typed contracts."""

from __future__ import annotations

from typing import Protocol, runtime_checkable

from pydantic import BaseModel


class TranscriptionResult(BaseModel):
    text: str
    language: str | None = None
    confidence: float | None = None
    is_final: bool = True
    provider: str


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
