"""Hardware & audio pipeline benchmark script for CertiDesk Voice AI (Phase 2)."""

from __future__ import annotations

import json
import math
import struct
import time

from app.engines.stt.audio import pcm16_to_wav_bytes, process_audio_bytes
from app.engines.stt.hardware import detect_hardware
from app.engines.vad.energy import UtteranceSegmenter


def _tone(duration_s: float, rate: int = 16000) -> bytes:
    n = int(duration_s * rate)
    samples = [int(math.sin(2.0 * math.pi * 440.0 * i / rate) * 12000) for i in range(n)]
    return struct.pack(f"<{n}h", *samples)


def main() -> None:
    profile = detect_hardware()
    results: dict[str, object] = {"hardware": profile.model_dump(), "benchmarks": []}
    benchmarks: list[dict[str, object]] = []

    for label, duration_s, src_rate in [("short_2s_16k", 2.0, 16000), ("long_10s_8k", 10.0, 8000)]:
        pcm = _tone(duration_s, src_rate)
        wav = pcm16_to_wav_bytes(pcm, src_rate)
        t0 = time.perf_counter()
        processed = process_audio_bytes(wav, target_sample_rate_hz=16000)
        audio_ms = (time.perf_counter() - t0) * 1000

        seg = UtteranceSegmenter(sample_rate_hz=16000)
        t1 = time.perf_counter()
        chunk_bytes = 6400  # 200ms chunks
        for off in range(0, len(processed.pcm16_bytes), chunk_bytes):
            seg.process_chunk(processed.pcm16_bytes[off : off + chunk_bytes])
        seg.flush()
        vad_ms = (time.perf_counter() - t1) * 1000

        benchmarks.append(
            {
                "sample": label,
                "audio_duration_s": processed.duration_seconds,
                "source_rate_hz": src_rate,
                "pipeline_ms": round(audio_ms, 2),
                "vad_ms": round(vad_ms, 2),
                "total_ms": round(audio_ms + vad_ms, 2),
                "rtf": round(((audio_ms + vad_ms) / 1000.0) / processed.duration_seconds, 5),
            }
        )

    results["benchmarks"] = benchmarks
    results["stt_model_inference_note"] = (
        "faster-whisper package is optional ('.[stt]'). Real Whisper model RTF is not "
        "fabricated when the package/model is not installed."
    )
    print(json.dumps(results, indent=2))


if __name__ == "__main__":
    main()
