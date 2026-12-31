"""Benchmark script for Phase 7 telephony codec, resampling, and webhook verification."""

from __future__ import annotations

import json
import math
import struct
import time

from app.telephony.audio_transport import (
    decode_alaw,
    decode_ulaw,
    encode_alaw,
    encode_ulaw,
    resample_internal_to_telephony,
    resample_telephony_to_internal,
)
from app.telephony.webhooks import WebhookSecurityVerifier, compute_webhook_signature


def main() -> None:
    pcm8k = struct.pack(
        "<160h", *[int(math.sin(2 * math.pi * 440 * i / 8000) * 12000) for i in range(160)]
    )

    t0 = time.perf_counter()
    for _ in range(1000):
        ul = encode_ulaw(pcm8k)
        decode_ulaw(ul)
    ulaw_us = round(((time.perf_counter() - t0) * 1_000_000) / 1000, 2)

    t1 = time.perf_counter()
    for _ in range(1000):
        al = encode_alaw(pcm8k)
        decode_alaw(al)
    alaw_us = round(((time.perf_counter() - t1) * 1_000_000) / 1000, 2)

    t2 = time.perf_counter()
    for _ in range(500):
        up = resample_telephony_to_internal(pcm8k)
        resample_internal_to_telephony(up)
    resample_us = round(((time.perf_counter() - t2) * 1_000_000) / 500, 2)

    verifier = WebhookSecurityVerifier()
    secret = "bench-secret"
    body = b'{"call_id":"CALL_1","state":"RINGING"}'
    ts = str(int(time.time()))
    sig = compute_webhook_signature(secret, ts, body)
    t3 = time.perf_counter()
    for i in range(1000):
        verifier.verify(
            secret=secret, signature=sig, timestamp=ts, raw_body=body, event_id=f"e_{i}"
        )
    webhook_us = round(((time.perf_counter() - t3) * 1_000_000) / 1000, 2)

    print(
        json.dumps(
            {
                "frame_duration_ms": 20,
                "ulaw_roundtrip_avg_us": ulaw_us,
                "alaw_roundtrip_avg_us": alaw_us,
                "resample_8k_16k_8k_avg_us": resample_us,
                "webhook_verify_avg_us": webhook_us,
                "note": "Measured on local CPU in sandbox mode. Real PSTN carrier latency is not fabricated.",
            },
            indent=2,
        )
    )


if __name__ == "__main__":
    main()
