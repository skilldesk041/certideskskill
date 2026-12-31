"""Opt-in OpenAI-compatible Audio Transcriptions API provider (never auto-fallback)."""

from __future__ import annotations

import time

import httpx

from app.core.exceptions import ProviderUnavailableError
from app.engines.stt.audio import pcm16_to_wav_bytes
from app.engines.stt.base import TranscriptionResult
from app.engines.stt.vocabulary import (
    build_initial_prompt,
    normalize_transcript_text,
    resolve_language_hint,
)

OPENAI_WHISPER_USD_PER_MINUTE = 0.006


class OpenAIWhisperAPIProvider:
    """Explicitly opt-in cloud STT adapter using the OpenAI audio transcriptions contract."""

    name = "openai_whisper_api"

    def __init__(
        self,
        *,
        api_key: str | None = None,
        base_url: str = "https://api.openai.com/v1",
        model: str = "whisper-1",
        allow_paid_api: bool = False,
        timeout_seconds: float = 30.0,
    ) -> None:
        self._api_key = api_key
        self._base_url = base_url.rstrip("/")
        self._model = model
        self._allow_paid_api = allow_paid_api
        self._timeout_seconds = timeout_seconds

    @property
    def is_available(self) -> bool:
        return bool(self._allow_paid_api and self._api_key)

    async def health_check(self) -> dict[str, object]:
        reason: str | None = None
        if not self._allow_paid_api:
            reason = "Paid STT API is disabled (set VOICE_AI_STT_ALLOW_PAID_API=true to enable)."
        elif not self._api_key:
            reason = "OPENAI_API_KEY is not configured."
        return {
            "provider": self.name,
            "available": self.is_available,
            "model": self._model,
            "is_paid": True,
            "estimated_usd_per_minute": OPENAI_WHISPER_USD_PER_MINUTE,
            "supported_languages": ["auto", "en", "hi", "hinglish"],
            "supports_streaming_native": False,
            "reason": reason,
        }

    async def transcribe(
        self,
        audio_bytes: bytes,
        *,
        sample_rate_hz: int = 16000,
        language_hint: str | None = None,
    ) -> TranscriptionResult:
        if not self._allow_paid_api:
            raise ProviderUnavailableError(
                "stt",
                self.name,
                "Paid STT API is disabled by configuration.",
            )
        if not self._api_key:
            raise ProviderUnavailableError("stt", self.name, "OPENAI_API_KEY is missing.")

        wav_bytes = pcm16_to_wav_bytes(audio_bytes, sample_rate_hz=sample_rate_hz)
        audio_duration = (len(audio_bytes) / 2) / sample_rate_hz if sample_rate_hz > 0 else 0.0
        resolved_lang = resolve_language_hint(language_hint)

        form_data: dict[str, str] = {
            "model": self._model,
            "response_format": "verbose_json",
            "prompt": build_initial_prompt(language_hint or "auto"),
        }
        if resolved_lang:
            form_data["language"] = resolved_lang

        started = time.perf_counter()
        async with httpx.AsyncClient(timeout=self._timeout_seconds) as client:
            try:
                response = await client.post(
                    f"{self._base_url}/audio/transcriptions",
                    headers={"Authorization": f"Bearer {self._api_key}"},
                    data=form_data,
                    files={"file": ("audio.wav", wav_bytes, "audio/wav")},
                )
            except httpx.HTTPError as exc:
                raise ProviderUnavailableError(
                    "stt", self.name, f"Cloud STT network error ({type(exc).__name__})."
                ) from exc

        elapsed_ms = round((time.perf_counter() - started) * 1000, 2)
        if response.status_code == 401:
            raise ProviderUnavailableError("stt", self.name, "Provider authentication failed.")
        if response.status_code == 429:
            raise ProviderUnavailableError("stt", self.name, "Provider quota exceeded.")
        if response.status_code >= 400:
            raise ProviderUnavailableError(
                "stt", self.name, f"Provider returned HTTP {response.status_code}."
            )

        payload = response.json()
        raw_text = str(payload.get("text", ""))
        normalized = normalize_transcript_text(raw_text)
        detected_lang = payload.get("language")
        est_cost = round((audio_duration / 60.0) * OPENAI_WHISPER_USD_PER_MINUTE, 6)
        rtf = round((elapsed_ms / 1000.0) / audio_duration, 4) if audio_duration > 0 else None

        return TranscriptionResult(
            text=normalized,
            raw_text=raw_text,
            normalized_text=normalized,
            language=str(detected_lang) if detected_lang else None,
            confidence=None,
            is_final=True,
            is_streaming_native=False,
            provider=self.name,
            model=self._model,
            audio_duration_seconds=round(audio_duration, 4),
            processing_duration_ms=elapsed_ms,
            real_time_factor=rtf,
            estimated_cost_usd=est_cost,
            financial_verification_required=True,
        )
