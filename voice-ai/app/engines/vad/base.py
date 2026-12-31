"""Voice Activity Detection (VAD) provider protocol and typed contracts."""

from __future__ import annotations

from typing import Protocol, runtime_checkable

from pydantic import BaseModel


class VADResult(BaseModel):
    speech_detected: bool
    probability: float | None = None
    provider: str


@runtime_checkable
class VADProvider(Protocol):
    name: str

    @property
    def is_available(self) -> bool: ...

    async def health_check(self) -> dict[str, object]: ...

    async def detect_speech(
        self,
        audio_frame: bytes,
        *,
        sample_rate_hz: int = 16000,
    ) -> VADResult: ...
