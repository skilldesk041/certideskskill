"""Controlled LRU+TTL audio cache strictly for non-sensitive static phrases."""

from __future__ import annotations

import hashlib
import json
import re
import time
from collections import OrderedDict
from dataclasses import dataclass

from app.engines.tts.base import SynthesisResult, VoiceConfig

_SENSITIVE_PATTERN = re.compile(r"(₹|\brs\.?\b|\binr\b|\d{3,})", re.IGNORECASE)


def is_safe_to_cache(normalized_text: str, *, allow_cache: bool = True) -> bool:
    """Reject personalized text, amounts, or phone-like numbers from shared cache."""
    if not allow_cache:
        return False
    if len(normalized_text) > 240:
        return False
    return _SENSITIVE_PATTERN.search(normalized_text) is None


def build_cache_key(
    *,
    provider: str,
    model: str | None,
    voice_id: str | None,
    language: str,
    normalized_text: str,
    config: VoiceConfig,
    dictionary_version: int,
) -> str:
    payload = {
        "provider": provider,
        "model": model or "",
        "voice_id": voice_id or "",
        "language": language,
        "text": normalized_text,
        "speed": config.speed,
        "pitch": config.pitch,
        "volume": config.volume,
        "style": config.style or "",
        "format": config.output_format,
        "sample_rate_hz": config.sample_rate_hz,
        "dict_version": dictionary_version,
    }
    raw = json.dumps(payload, sort_keys=True, separators=(",", ":")).encode("utf-8")
    return hashlib.sha256(raw).hexdigest()


@dataclass
class _CacheEntry:
    result: SynthesisResult
    expires_at: float
    byte_size: int


class StaticPhraseAudioCache:
    """Bounded in-memory cache for reusable non-sensitive phrases (greetings, disclosures)."""

    def __init__(
        self,
        *,
        max_entries: int = 128,
        max_bytes: int = 16 * 1024 * 1024,
        ttl_seconds: int = 3600,
    ) -> None:
        self._max_entries = max_entries
        self._max_bytes = max_bytes
        self._ttl_seconds = ttl_seconds
        self._entries: OrderedDict[str, _CacheEntry] = OrderedDict()
        self._current_bytes = 0
        self.hits = 0
        self.misses = 0
        self.evictions = 0
        self.rejected_sensitive = 0

    def get(self, key: str) -> SynthesisResult | None:
        entry = self._entries.get(key)
        if entry is None:
            self.misses += 1
            return None
        if time.monotonic() >= entry.expires_at:
            self._remove(key)
            self.misses += 1
            return None
        self._entries.move_to_end(key)
        self.hits += 1
        return entry.result.model_copy(
            update={"cache_hit": True, "estimated_cost_usd": 0.0}
        )

    def put(self, key: str, result: SynthesisResult, *, normalized_text: str) -> bool:
        if not is_safe_to_cache(normalized_text):
            self.rejected_sensitive += 1
            return False
        size = len(result.audio_bytes)
        if size > self._max_bytes:
            return False
        if key in self._entries:
            self._remove(key)
        while (
            len(self._entries) >= self._max_entries
            or self._current_bytes + size > self._max_bytes
        ) and self._entries:
            oldest_key, _ = self._entries.popitem(last=False)
            self.evictions += 1
            # Adjust byte count accurately
            self._recompute_bytes()
        self._entries[key] = _CacheEntry(
            result=result,
            expires_at=time.monotonic() + self._ttl_seconds,
            byte_size=size,
        )
        self._current_bytes += size
        return True

    def clear(self) -> int:
        count = len(self._entries)
        self._entries.clear()
        self._current_bytes = 0
        return count

    def stats(self) -> dict[str, object]:
        total = self.hits + self.misses
        return {
            "entries": len(self._entries),
            "bytes_used": self._current_bytes,
            "max_bytes": self._max_bytes,
            "hits": self.hits,
            "misses": self.misses,
            "evictions": self.evictions,
            "rejected_sensitive": self.rejected_sensitive,
            "hit_rate": round(self.hits / total, 4) if total > 0 else 0.0,
        }

    def _remove(self, key: str) -> None:
        removed = self._entries.pop(key, None)
        if removed:
            self._current_bytes = max(0, self._current_bytes - removed.byte_size)

    def _recompute_bytes(self) -> None:
        self._current_bytes = sum(e.byte_size for e in self._entries.values())
