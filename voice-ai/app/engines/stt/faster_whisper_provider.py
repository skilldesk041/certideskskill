"""Faster Whisper local CPU/GPU STT adapter with lazy loading & idle unloading."""

from __future__ import annotations

import asyncio
import importlib.util
import io
import time
from typing import Any

from app.core.exceptions import ProviderUnavailableError
from app.core.logging import get_logger
from app.engines.stt.audio import pcm16_to_wav_bytes
from app.engines.stt.base import TranscriptionResult, TranscriptionSegment
from app.engines.stt.vocabulary import (
    build_initial_prompt,
    normalize_transcript_text,
    resolve_language_hint,
)

logger = get_logger("voice_ai.stt.faster_whisper")


class FasterWhisperSTTProvider:
    """Local INT8 Faster Whisper provider supporting Hindi, English, and Hinglish."""

    name = "faster_whisper"

    def __init__(
        self,
        *,
        model_size: str = "tiny",
        device: str = "cpu",
        compute_type: str = "int8",
        download_root: str | None = None,
        local_files_only: bool = True,
        cpu_threads: int = 2,
        beam_size: int = 1,
        idle_unload_seconds: int = 300,
        max_concurrency: int = 1,
        timeout_seconds: float = 30.0,
    ) -> None:
        self._model_size = model_size
        self._device = device
        self._compute_type = compute_type
        self._download_root = download_root
        self._local_files_only = local_files_only
        self._cpu_threads = cpu_threads
        self._beam_size = beam_size
        self._idle_unload_seconds = idle_unload_seconds
        self._timeout_seconds = timeout_seconds

        self._model: Any = None
        self._model_load_time_ms: float | None = None
        self._last_used_monotonic: float = 0.0
        self._load_lock = asyncio.Lock()
        self._semaphore = asyncio.Semaphore(max(1, max_concurrency))

    @property
    def package_installed(self) -> bool:
        return importlib.util.find_spec("faster_whisper") is not None

    @property
    def is_available(self) -> bool:
        return self.package_installed

    @property
    def model_loaded(self) -> bool:
        return self._model is not None

    @property
    def model_load_time_ms(self) -> float | None:
        return self._model_load_time_ms

    async def health_check(self) -> dict[str, object]:
        installed = self.package_installed
        return {
            "provider": self.name,
            "available": installed,
            "model": self._model_size,
            "device": self._device,
            "compute_type": self._compute_type,
            "model_loaded": self.model_loaded,
            "model_load_time_ms": self._model_load_time_ms,
            "local_files_only": self._local_files_only,
            "is_paid": False,
            "supported_languages": ["auto", "en", "hi", "hinglish"],
            "supports_streaming_native": False,
            "reason": (
                None
                if installed
                else "Install optional extra: uv pip install -e '.[stt]' to enable faster-whisper."
            ),
        }

    async def _ensure_loaded(self) -> Any:
        if self._model is not None:
            return self._model
        if not self.package_installed:
            raise ProviderUnavailableError(
                "stt",
                self.name,
                "faster-whisper package is not installed. Install with optional extra '.[stt]'.",
            )
        async with self._load_lock:
            if self._model is not None:
                return self._model
            started = time.perf_counter()

            def _load_sync() -> Any:
                from faster_whisper import WhisperModel

                return WhisperModel(
                    self._model_size,
                    device=self._device,
                    compute_type=self._compute_type,
                    download_root=self._download_root,
                    local_files_only=self._local_files_only,
                    cpu_threads=self._cpu_threads,
                )

            try:
                self._model = await asyncio.to_thread(_load_sync)
            except Exception as exc:
                logger.warning("Failed to load faster-whisper model: %s", type(exc).__name__)
                raise ProviderUnavailableError(
                    "stt",
                    self.name,
                    f"Model '{self._model_size}' could not be loaded ({type(exc).__name__}).",
                ) from exc
            self._model_load_time_ms = round((time.perf_counter() - started) * 1000, 2)
            self._last_used_monotonic = time.monotonic()
            logger.info(
                "Loaded faster-whisper model=%s device=%s compute=%s in %.1fms",
                self._model_size,
                self._device,
                self._compute_type,
                self._model_load_time_ms,
            )
            return self._model

    async def unload_if_idle(self) -> bool:
        if self._model is None:
            return False
        if (time.monotonic() - self._last_used_monotonic) < self._idle_unload_seconds:
            return False
        async with self._load_lock:
            self._model = None
            return True

    async def unload(self) -> None:
        async with self._load_lock:
            self._model = None

    async def transcribe(
        self,
        audio_bytes: bytes,
        *,
        sample_rate_hz: int = 16000,
        language_hint: str | None = None,
    ) -> TranscriptionResult:
        model = await self._ensure_loaded()
        resolved_lang = resolve_language_hint(language_hint)
        initial_prompt = build_initial_prompt(language_hint or "auto")
        wav_bytes = pcm16_to_wav_bytes(audio_bytes, sample_rate_hz=sample_rate_hz)
        audio_duration = (len(audio_bytes) / 2) / sample_rate_hz if sample_rate_hz > 0 else 0.0

        def _transcribe_sync() -> tuple[str, str | None, float | None, list[TranscriptionSegment]]:
            segments_iter, info = model.transcribe(
                io.BytesIO(wav_bytes),
                language=resolved_lang,
                beam_size=self._beam_size,
                vad_filter=False,  # handled upstream by our UtteranceSegmenter
                initial_prompt=initial_prompt,
            )
            parsed_segments: list[TranscriptionSegment] = []
            text_parts: list[str] = []
            for seg in segments_iter:
                seg_text = str(seg.text).strip()
                if seg_text:
                    text_parts.append(seg_text)
                parsed_segments.append(
                    TranscriptionSegment(
                        start_ms=int(round(float(seg.start) * 1000)),
                        end_ms=int(round(float(seg.end) * 1000)),
                        text=seg_text,
                        avg_logprob=(
                            round(float(seg.avg_logprob), 4)
                            if getattr(seg, "avg_logprob", None) is not None
                            else None
                        ),
                        no_speech_prob=(
                            round(float(seg.no_speech_prob), 4)
                            if getattr(seg, "no_speech_prob", None) is not None
                            else None
                        ),
                    )
                )
            detected_lang = getattr(info, "language", None)
            lang_prob = getattr(info, "language_probability", None)
            return (
                " ".join(text_parts),
                str(detected_lang) if detected_lang else None,
                round(float(lang_prob), 4) if lang_prob is not None else None,
                parsed_segments,
            )

        async with self._semaphore:
            started = time.perf_counter()
            try:
                raw_text, detected_lang, lang_prob, segments = await asyncio.wait_for(
                    asyncio.to_thread(_transcribe_sync),
                    timeout=self._timeout_seconds,
                )
            except TimeoutError as exc:
                raise ProviderUnavailableError(
                    "stt", self.name, f"Inference timed out after {self._timeout_seconds}s."
                ) from exc
            elapsed_ms = round((time.perf_counter() - started) * 1000, 2)
            self._last_used_monotonic = time.monotonic()

        rtf = round((elapsed_ms / 1000.0) / audio_duration, 4) if audio_duration > 0 else None
        normalized = normalize_transcript_text(raw_text)
        return TranscriptionResult(
            text=normalized,
            raw_text=raw_text,
            normalized_text=normalized,
            language=detected_lang,
            language_probability=lang_prob,
            confidence=None,  # Whisper does not expose calibrated word confidence scores
            is_final=True,
            is_streaming_native=False,
            provider=self.name,
            model=self._model_size,
            audio_duration_seconds=round(audio_duration, 4),
            processing_duration_ms=elapsed_ms,
            real_time_factor=rtf,
            estimated_cost_usd=0.0,
            financial_verification_required=True,
            segments=segments,
        )
