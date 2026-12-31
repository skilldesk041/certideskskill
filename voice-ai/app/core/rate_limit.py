"""Sliding-window in-memory rate limiter for REST and WebSocket endpoints."""

from __future__ import annotations

import asyncio
import math
import time
from collections import deque

from app.core.exceptions import RateLimitError


class SlidingWindowRateLimiter:
    """Thread/async-safe per-key sliding-window rate limiter with lazy pruning."""

    def __init__(self, max_requests: int, window_seconds: int) -> None:
        self._max_requests = max_requests
        self._window_seconds = window_seconds
        self._buckets: dict[str, deque[float]] = {}
        self._lock = asyncio.Lock()

    async def check(self, key: str) -> None:
        now = time.monotonic()
        cutoff = now - self._window_seconds
        async with self._lock:
            bucket = self._buckets.get(key)
            if bucket is None:
                bucket = deque()
                self._buckets[key] = bucket
            while bucket and bucket[0] <= cutoff:
                bucket.popleft()
            if len(bucket) >= self._max_requests:
                retry_after = max(1, math.ceil(bucket[0] + self._window_seconds - now))
                raise RateLimitError(retry_after_seconds=retry_after)
            bucket.append(now)

    async def cleanup_stale(self) -> int:
        now = time.monotonic()
        cutoff = now - self._window_seconds
        removed = 0
        async with self._lock:
            empty_keys: list[str] = []
            for key, bucket in self._buckets.items():
                while bucket and bucket[0] <= cutoff:
                    bucket.popleft()
                if not bucket:
                    empty_keys.append(key)
            for key in empty_keys:
                del self._buckets[key]
                removed += 1
        return removed
