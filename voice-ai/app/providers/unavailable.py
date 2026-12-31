"""Explicit unavailable provider implementations (never fake success)."""

from __future__ import annotations

from collections.abc import AsyncIterator

from app.core.exceptions import ProviderUnavailableError
from app.engines.llm.base import (
    LLMCompletionResult,
    LLMMessage,
    LLMProviderCapabilities,
    LLMStreamChunk,
)
from app.engines.stt.base import TranscriptionResult
from app.engines.tts.base import SynthesisResult, VoiceConfig, VoiceInfo
from app.engines.vad.base import VADResult


class UnavailableSTTProvider:
    def __init__(self, configured_name: str = "none", reason: str | None = None) -> None:
        self.name = configured_name
        self._reason = reason or "No STT provider is configured in Phase 1."

    @property
    def is_available(self) -> bool:
        return False

    async def health_check(self) -> dict[str, object]:
        return {"provider": self.name, "available": False, "reason": self._reason}

    async def transcribe(
        self,
        audio_bytes: bytes,
        *,
        sample_rate_hz: int = 16000,
        language_hint: str | None = None,
    ) -> TranscriptionResult:
        raise ProviderUnavailableError("stt", self.name, self._reason)


class UnavailableTTSProvider:
    def __init__(self, configured_name: str = "none", reason: str | None = None) -> None:
        self.name = configured_name
        self._reason = reason or "No TTS provider is configured in Phase 1."

    @property
    def is_available(self) -> bool:
        return False

    async def health_check(self) -> dict[str, object]:
        return {"provider": self.name, "available": False, "reason": self._reason}

    async def list_voices(self) -> list[VoiceInfo]:
        return []

    async def synthesize(
        self,
        text: str,
        *,
        voice_id: str | None = None,
        language: str = "en-IN",
        config: VoiceConfig | None = None,
    ) -> SynthesisResult:
        raise ProviderUnavailableError("tts", self.name, self._reason)


class UnavailableLLMProvider:
    def __init__(self, configured_name: str = "none", reason: str | None = None) -> None:
        self.name = configured_name
        self.model: str | None = None
        self._reason = reason or "No LLM provider is configured."

    @property
    def is_available(self) -> bool:
        return False

    def capabilities(self) -> LLMProviderCapabilities:
        return LLMProviderCapabilities(provider=self.name, model=None)

    async def health_check(self) -> dict[str, object]:
        return {"provider": self.name, "available": False, "reason": self._reason}

    async def generate(
        self,
        messages: list[LLMMessage],
        *,
        max_tokens: int = 256,
        temperature: float = 0.2,
    ) -> LLMCompletionResult:
        raise ProviderUnavailableError("llm", self.name, self._reason)

    async def stream_generate(
        self,
        messages: list[LLMMessage],
        *,
        max_tokens: int = 256,
        temperature: float = 0.2,
    ) -> AsyncIterator[LLMStreamChunk]:
        raise ProviderUnavailableError("llm", self.name, self._reason)
        yield LLMStreamChunk()  # pragma: no cover


class UnavailableVADProvider:
    def __init__(self, configured_name: str = "none", reason: str | None = None) -> None:
        self.name = configured_name
        self._reason = reason or "No VAD provider is configured in Phase 1."

    @property
    def is_available(self) -> bool:
        return False

    async def health_check(self) -> dict[str, object]:
        return {"provider": self.name, "available": False, "reason": self._reason}

    async def detect_speech(
        self,
        audio_frame: bytes,
        *,
        sample_rate_hz: int = 16000,
    ) -> VADResult:
        raise ProviderUnavailableError("vad", self.name, self._reason)
