"""Lightweight CPU-only Energy + ZCR VAD and buffered utterance segmenter."""

from __future__ import annotations

import array
import math
import sys
from collections import deque
from dataclasses import dataclass

from app.engines.vad.base import VADResult


def _compute_rms_and_zcr(pcm16_bytes: bytes) -> tuple[float, float]:
    if len(pcm16_bytes) < 2:
        return 0.0, 0.0
    usable = len(pcm16_bytes) - (len(pcm16_bytes) % 2)
    samples: array.array[int] = array.array("h")
    samples.frombytes(pcm16_bytes[:usable])
    if sys.byteorder != "little":
        samples.byteswap()
    if not samples:
        return 0.0, 0.0

    sum_sq = 0.0
    zero_crossings = 0
    prev = samples[0]
    for s in samples:
        norm = s / 32768.0
        sum_sq += norm * norm
        if (s >= 0 > prev) or (s < 0 <= prev):
            zero_crossings += 1
        prev = s
    rms = math.sqrt(sum_sq / len(samples))
    zcr = zero_crossings / len(samples)
    return rms, zcr


class EnergyVADProvider:
    """Zero-dependency CPU VAD suitable for low-memory environments and silence gating."""

    name = "energy"

    def __init__(self, speech_threshold: float = 0.015) -> None:
        self._threshold = speech_threshold

    @property
    def is_available(self) -> bool:
        return True

    async def health_check(self) -> dict[str, object]:
        return {
            "provider": self.name,
            "available": True,
            "threshold": self._threshold,
            "mode": "cpu_energy_zcr",
        }

    async def detect_speech(
        self,
        audio_frame: bytes,
        *,
        sample_rate_hz: int = 16000,
    ) -> VADResult:
        rms, zcr = _compute_rms_and_zcr(audio_frame)
        # Mild high-ZCR burst rejection helps ignore pure static/hiss
        speech_like = rms >= self._threshold and zcr < 0.45
        prob = min(1.0, rms / max(self._threshold * 2.5, 1e-6))
        return VADResult(
            speech_detected=speech_like,
            probability=round(prob, 4),
            provider=self.name,
        )


@dataclass
class VADEvent:
    event_type: str  # "speech_started" | "speech_ended"
    audio_bytes: bytes | None = None
    start_ms: int = 0
    end_ms: int = 0


class UtteranceSegmenter:
    """Stateful VAD utterance segmenter with pre-roll, min duration, and silence timeout."""

    def __init__(
        self,
        *,
        sample_rate_hz: int = 16000,
        speech_threshold: float = 0.015,
        min_speech_ms: int = 250,
        silence_timeout_ms: int = 800,
        max_utterance_ms: int = 20000,
        pre_roll_chunks: int = 4,
        max_buffer_bytes: int = 1024 * 1024,
    ) -> None:
        self._sample_rate_hz = sample_rate_hz
        self._threshold = speech_threshold
        self._min_speech_ms = min_speech_ms
        self._silence_timeout_ms = silence_timeout_ms
        self._max_utterance_ms = max_utterance_ms
        self._max_buffer_bytes = max_buffer_bytes

        self._pre_roll: deque[bytes] = deque(maxlen=max(0, pre_roll_chunks))
        self._buffer = bytearray()
        self._in_speech = False
        self._speech_start_ms = 0
        self._current_ms = 0
        self._silence_ms = 0
        self._speech_ms = 0

    def _chunk_duration_ms(self, pcm16_bytes: bytes) -> int:
        samples = len(pcm16_bytes) // 2
        if self._sample_rate_hz <= 0:
            return 0
        return int(round((samples / self._sample_rate_hz) * 1000))

    def process_chunk(self, pcm16_bytes: bytes) -> list[VADEvent]:
        events: list[VADEvent] = []
        chunk_ms = self._chunk_duration_ms(pcm16_bytes)
        rms, zcr = _compute_rms_and_zcr(pcm16_bytes)
        is_speech = rms >= self._threshold and zcr < 0.45

        if not self._in_speech:
            if is_speech:
                self._in_speech = True
                self._speech_start_ms = self._current_ms
                self._speech_ms = chunk_ms
                self._silence_ms = 0
                self._buffer.clear()
                for pre in self._pre_roll:
                    self._buffer.extend(pre)
                self._buffer.extend(pcm16_bytes)
                self._pre_roll.clear()
                events.append(
                    VADEvent(event_type="speech_started", start_ms=self._speech_start_ms)
                )
            else:
                self._pre_roll.append(pcm16_bytes)
        else:
            if len(self._buffer) + len(pcm16_bytes) <= self._max_buffer_bytes:
                self._buffer.extend(pcm16_bytes)
            if is_speech:
                self._speech_ms += chunk_ms
                self._silence_ms = 0
            else:
                self._silence_ms += chunk_ms

            utterance_ms = self._current_ms + chunk_ms - self._speech_start_ms
            if (
                self._silence_ms >= self._silence_timeout_ms
                or utterance_ms >= self._max_utterance_ms
            ):
                if self._speech_ms >= self._min_speech_ms:
                    events.append(
                        VADEvent(
                            event_type="speech_ended",
                            audio_bytes=bytes(self._buffer),
                            start_ms=self._speech_start_ms,
                            end_ms=self._current_ms + chunk_ms,
                        )
                    )
                self._in_speech = False
                self._buffer.clear()
                self._silence_ms = 0
                self._speech_ms = 0

        self._current_ms += chunk_ms
        return events

    def flush(self) -> list[VADEvent]:
        if not self._in_speech or self._speech_ms < self._min_speech_ms or not self._buffer:
            self._in_speech = False
            self._buffer.clear()
            return []
        event = VADEvent(
            event_type="speech_ended",
            audio_bytes=bytes(self._buffer),
            start_ms=self._speech_start_ms,
            end_ms=self._current_ms,
        )
        self._in_speech = False
        self._buffer.clear()
        self._silence_ms = 0
        self._speech_ms = 0
        return [event]
