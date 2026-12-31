"""Real-time barge-in and echo-aware interruption controller."""

from __future__ import annotations

import asyncio
import time
from dataclasses import dataclass, field


@dataclass
class InterruptionState:
    """Tracks active playback, synthesis cancellation token, and echo cooldown."""

    min_speech_ms: int = 200
    echo_cooldown_ms: int = 180
    is_playing: bool = False
    playback_started_at: float = 0.0
    cancel_event: asyncio.Event = field(default_factory=asyncio.Event)
    interruptions_count: int = 0
    false_interruptions_suppressed: int = 0
    last_interruption_latency_ms: float | None = None

    def begin_playback(self) -> asyncio.Event:
        self.cancel_event = asyncio.Event()
        self.is_playing = True
        self.playback_started_at = time.monotonic()
        return self.cancel_event

    def stop_playback(self) -> None:
        self.is_playing = False
        self.cancel_event.set()

    def evaluate_barge_in(
        self,
        *,
        speech_duration_ms: int,
        is_likely_echo: bool = False,
    ) -> bool:
        """Return True only when genuine recipient speech should interrupt playback."""
        if not self.is_playing:
            return False

        elapsed_ms = (time.monotonic() - self.playback_started_at) * 1000.0
        if is_likely_echo or elapsed_ms < self.echo_cooldown_ms:
            self.false_interruptions_suppressed += 1
            return False

        if speech_duration_ms < self.min_speech_ms:
            self.false_interruptions_suppressed += 1
            return False

        t0 = time.perf_counter()
        self.cancel_event.set()
        self.is_playing = False
        self.interruptions_count += 1
        self.last_interruption_latency_ms = round((time.perf_counter() - t0) * 1000.0, 3)
        return True
