"""Benchmark script for Phase 4 TTS text normalization, cache, and barge-in latency."""

from __future__ import annotations

import json
import time

from app.engines.tts.barge_in import InterruptionState
from app.engines.tts.base import SynthesisResult, VoiceConfig
from app.engines.tts.cache import StaticPhraseAudioCache, build_cache_key
from app.engines.tts.normalizer import normalize_for_speech


def main() -> None:
    samples = [
        ("en", "Hello, I am the CertiDesk automated AI assistant. Your ₹1,500 ADCA fee is due on 2026-01-15."),
        ("hi", "नमस्ते, मैं सर्टिडेस्क का स्वचालित एआई सहायक हूँ। आपकी ₹500 CCC फीस 05/02/2026 तक जमा करें।"),
        ("hinglish", "Namaste! Aapki Rs. 2000 DCA pending fees due date 2026-01-20 hai."),
    ]
    norm_results = []
    for lang, text in samples:
        t0 = time.perf_counter()
        out = normalize_for_speech(text, language=lang)
        ms = round((time.perf_counter() - t0) * 1000, 3)
        norm_results.append(
            {
                "language": lang,
                "duration_ms": ms,
                "sentences": out.sentence_count,
                "extracted_amounts": out.extracted_amounts,
            }
        )

    cache = StaticPhraseAudioCache()
    cfg = VoiceConfig(language="hinglish")
    key = build_cache_key(
        provider="bench",
        model="m",
        voice_id="v",
        language="hinglish",
        normalized_text="Namaste, dhanyavad.",
        config=cfg,
        dictionary_version=1,
    )
    cache.put(key, SynthesisResult(audio_bytes=b"x" * 1024, provider="bench"), normalized_text="Namaste, dhanyavad.")
    t1 = time.perf_counter()
    for _ in range(1000):
        cache.get(key)
    cache_lookup_us = round(((time.perf_counter() - t1) * 1_000_000) / 1000, 2)

    barge = InterruptionState(min_speech_ms=200, echo_cooldown_ms=0)
    barge.begin_playback()
    barge.evaluate_barge_in(speech_duration_ms=250, is_likely_echo=False)

    print(
        json.dumps(
            {
                "normalization": norm_results,
                "cache_lookup_avg_us": cache_lookup_us,
                "barge_in_cancel_latency_ms": barge.last_interruption_latency_ms,
                "note": "No local Piper binary or paid TTS API key is active on this host; live audio synthesis RTF is not fabricated.",
            },
            indent=2,
            ensure_ascii=False,
        )
    )


if __name__ == "__main__":
    main()
