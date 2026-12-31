"""Webhook signature verification, timestamp replay protection, and deduplication."""

from __future__ import annotations

import hashlib
import hmac
import time
from collections import OrderedDict

from app.core.exceptions import AuthenticationError


def compute_webhook_signature(secret: str, timestamp: str, raw_body: bytes) -> str:
    payload = f"{timestamp}.".encode() + raw_body
    return hmac.new(secret.encode("utf-8"), payload, hashlib.sha256).hexdigest()


class WebhookSecurityVerifier:
    """Enforces HMAC-SHA256 verification, replay window, and bounded event deduplication."""

    def __init__(
        self,
        *,
        max_timestamp_skew_seconds: int = 300,
        max_dedup_entries: int = 2048,
    ) -> None:
        self._max_skew = max_timestamp_skew_seconds
        self._max_dedup = max_dedup_entries
        self._seen_events: OrderedDict[str, float] = OrderedDict()
        self.verified_count = 0
        self.rejected_count = 0
        self.duplicate_count = 0

    def verify(
        self,
        *,
        secret: str | None,
        signature: str | None,
        timestamp: str | None,
        raw_body: bytes,
        event_id: str | None = None,
    ) -> bool:
        """Return True if newly verified, False if duplicate. Raises AuthenticationError on invalid."""
        if not secret:
            self.rejected_count += 1
            raise AuthenticationError(
                "WEBHOOK_SECRET_MISSING",
                "Webhook signing secret is not configured for this provider.",
            )
        if not signature or not timestamp:
            self.rejected_count += 1
            raise AuthenticationError(
                "WEBHOOK_SIGNATURE_MISSING",
                "Missing webhook signature or timestamp header.",
            )
        try:
            ts_int = int(timestamp)
        except ValueError as exc:
            self.rejected_count += 1
            raise AuthenticationError("WEBHOOK_TIMESTAMP_INVALID", "Invalid webhook timestamp.") from exc

        if abs(int(time.time()) - ts_int) > self._max_skew:
            self.rejected_count += 1
            raise AuthenticationError("WEBHOOK_TIMESTAMP_EXPIRED", "Webhook timestamp outside replay window.")

        expected = compute_webhook_signature(secret, timestamp, raw_body)
        if not hmac.compare_digest(signature.strip().lower(), expected.lower()):
            self.rejected_count += 1
            raise AuthenticationError("WEBHOOK_SIGNATURE_INVALID", "Invalid webhook signature.")

        if event_id:
            if event_id in self._seen_events:
                self.duplicate_count += 1
                return False
            while len(self._seen_events) >= self._max_dedup:
                self._seen_events.popitem(last=False)
            self._seen_events[event_id] = time.monotonic()

        self.verified_count += 1
        return True
