"""Audio validation, mono conversion, resampling, normalization, and clipping detection."""

from __future__ import annotations

import array
import io
import math
import sys
import wave
from typing import Literal

from pydantic import BaseModel

from app.core.exceptions import VoiceAIError

AudioFormat = Literal["wav", "pcm16", "webm", "opus", "unknown"]

SUPPORTED_INPUT_FORMATS: frozenset[str] = frozenset({"wav", "pcm16"})
TARGET_SAMPLE_RATE_HZ = 16000
TELEPHONY_SAMPLE_RATE_HZ = 8000


class ProcessedAudio(BaseModel):
    pcm16_bytes: bytes
    sample_rate_hz: int
    channels: int = 1
    duration_seconds: float
    rms_level: float
    peak_level: float
    clipped_ratio: float
    is_clipped: bool
    source_format: AudioFormat
    source_sample_rate_hz: int
    source_channels: int
    normalized: bool


def detect_audio_format(data: bytes, filename: str | None = None, content_type: str | None = None) -> AudioFormat:
    if len(data) >= 12 and data[:4] == b"RIFF" and data[8:12] == b"WAVE":
        return "wav"
    if len(data) >= 4 and data[:4] == b"\x1a\x45\xdf\xa3":
        return "webm"
    if len(data) >= 4 and data[:4] == b"OggS":
        return "opus"
    if content_type:
        lowered = content_type.lower()
        if "wav" in lowered:
            return "wav"
        if "pcm" in lowered or "l16" in lowered:
            return "pcm16"
        if "webm" in lowered:
            return "webm"
        if "opus" in lowered or "ogg" in lowered:
            return "opus"
    if filename:
        ext = filename.lower().rsplit(".", 1)[-1] if "." in filename else ""
        if ext == "wav":
            return "wav"
        if ext in {"pcm", "raw"}:
            return "pcm16"
        if ext == "webm":
            return "webm"
        if ext in {"opus", "ogg"}:
            return "opus"
    return "unknown"


def _to_signed_int16_array(pcm16_bytes: bytes) -> array.array[int]:
    if len(pcm16_bytes) % 2 != 0:
        raise VoiceAIError(400, "INVALID_AUDIO", "PCM16 byte length must be even.")
    samples: array.array[int] = array.array("h")
    samples.frombytes(pcm16_bytes)
    if sys.byteorder != "little":
        samples.byteswap()
    return samples


def _from_signed_int16_array(samples: array.array[int]) -> bytes:
    if sys.byteorder != "little":
        copied = array.array("h", samples)
        copied.byteswap()
        return copied.tobytes()
    return samples.tobytes()


def downmix_to_mono(samples: array.array[int], channels: int) -> array.array[int]:
    if channels <= 1:
        return samples
    mono: array.array[int] = array.array("h")
    frame_count = len(samples) // channels
    for i in range(frame_count):
        base = i * channels
        total = 0
        for ch in range(channels):
            total += samples[base + ch]
        mono.append(int(total // channels))
    return mono


def resample_pcm16_linear(
    samples: array.array[int],
    source_rate_hz: int,
    target_rate_hz: int,
) -> array.array[int]:
    """Lightweight linear resampler supporting 8kHz <-> 16kHz <-> 44.1/48kHz."""
    if source_rate_hz == target_rate_hz or len(samples) == 0:
        return samples
    if source_rate_hz <= 0 or target_rate_hz <= 0:
        raise VoiceAIError(400, "INVALID_SAMPLE_RATE", "Sample rate must be positive.")

    ratio = source_rate_hz / target_rate_hz
    out_len = max(1, int(len(samples) / ratio))
    out: array.array[int] = array.array("h")
    last_idx = len(samples) - 1
    for i in range(out_len):
        src_pos = i * ratio
        idx = int(src_pos)
        frac = src_pos - idx
        if idx >= last_idx:
            val = samples[last_idx]
        else:
            val = int(round(samples[idx] * (1.0 - frac) + samples[idx + 1] * frac))
        out.append(max(-32768, min(32767, val)))
    return out


def compute_audio_metrics(samples: array.array[int]) -> tuple[float, float, float]:
    """Return (rms_level, peak_level, clipped_ratio) normalized to [0.0, 1.0]."""
    if not samples:
        return 0.0, 0.0, 0.0
    sum_sq = 0.0
    peak = 0
    clipped = 0
    for s in samples:
        abs_s = abs(s)
        if abs_s > peak:
            peak = abs_s
        if abs_s >= 32700:
            clipped += 1
        norm = s / 32768.0
        sum_sq += norm * norm
    rms = math.sqrt(sum_sq / len(samples))
    return round(rms, 6), round(peak / 32768.0, 6), round(clipped / len(samples), 6)


def remove_dc_offset_and_normalize(
    samples: array.array[int],
    *,
    target_peak: float = 0.85,
    apply_normalization: bool = True,
) -> tuple[array.array[int], bool]:
    if not samples:
        return samples, False
    mean = sum(samples) / len(samples)
    centered = [s - mean for s in samples]
    peak = max((abs(v) for v in centered), default=0.0)
    if not apply_normalization or peak < 250.0:
        out: array.array[int] = array.array(
            "h", (max(-32768, min(32767, int(round(v)))) for v in centered)
        )
        return out, False
    gain = min(4.0, (target_peak * 32767.0) / peak)
    out = array.array(
        "h",
        (max(-32768, min(32767, int(round(v * gain)))) for v in centered),
    )
    return out, True


def pcm16_to_wav_bytes(pcm16_bytes: bytes, sample_rate_hz: int = TARGET_SAMPLE_RATE_HZ) -> bytes:
    """Wrap mono 16-bit PCM bytes inside a standard WAV container."""
    buf = io.BytesIO()
    with wave.open(buf, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(sample_rate_hz)
        wf.writeframes(pcm16_bytes)
    return buf.getvalue()


def process_audio_bytes(
    data: bytes,
    *,
    filename: str | None = None,
    content_type: str | None = None,
    input_sample_rate_hz: int = TARGET_SAMPLE_RATE_HZ,
    target_sample_rate_hz: int = TARGET_SAMPLE_RATE_HZ,
    max_duration_seconds: float = 60.0,
    max_bytes: int = 10 * 1024 * 1024,
    normalize: bool = True,
) -> ProcessedAudio:
    """Validate, decode, downmix, resample, and analyze incoming audio."""
    if not data:
        raise VoiceAIError(400, "EMPTY_AUDIO", "Audio payload is empty.")
    if len(data) > max_bytes:
        raise VoiceAIError(
            413,
            "AUDIO_TOO_LARGE",
            f"Audio exceeds maximum allowed size of {max_bytes // (1024 * 1024)} MB.",
        )

    fmt = detect_audio_format(data, filename=filename, content_type=content_type)
    if fmt in {"webm", "opus"}:
        raise VoiceAIError(
            415,
            "AUDIO_DECODER_UNAVAILABLE",
            f"Format '{fmt}' requires an external decoder (ffmpeg/av). "
            "Send 16-bit PCM or WAV audio directly.",
        )
    if fmt == "unknown":
        # Allow raw PCM16 only when explicitly requested by content-type/extension
        raise VoiceAIError(
            415,
            "UNSUPPORTED_AUDIO_FORMAT",
            "Unsupported audio format. Provide WAV or raw PCM16 audio.",
        )

    if fmt == "wav":
        try:
            with wave.open(io.BytesIO(data), "rb") as wf:
                channels = wf.getnchannels()
                sample_width = wf.getsampwidth()
                source_rate = wf.getframerate()
                raw_frames = wf.readframes(wf.getnframes())
        except (wave.Error, EOFError) as exc:
            raise VoiceAIError(400, "INVALID_WAV", "Corrupted or invalid WAV file.") from exc
        if sample_width != 2:
            raise VoiceAIError(
                415,
                "UNSUPPORTED_SAMPLE_WIDTH",
                f"Only 16-bit PCM WAV is supported (got {sample_width * 8}-bit).",
            )
    else:
        channels = 1
        source_rate = input_sample_rate_hz
        raw_frames = data

    samples = _to_signed_int16_array(raw_frames)
    mono = downmix_to_mono(samples, channels)
    duration = len(mono) / source_rate if source_rate > 0 else 0.0

    if duration <= 0.0:
        raise VoiceAIError(400, "EMPTY_AUDIO", "Decoded audio contains zero samples.")
    if duration > max_duration_seconds:
        raise VoiceAIError(
            400,
            "AUDIO_TOO_LONG",
            f"Audio duration ({duration:.1f}s) exceeds maximum limit ({max_duration_seconds:.0f}s).",
        )

    resampled = resample_pcm16_linear(mono, source_rate, target_sample_rate_hz)
    rms, peak, clipped_ratio = compute_audio_metrics(resampled)
    cleaned, did_normalize = remove_dc_offset_and_normalize(
        resampled, apply_normalization=normalize
    )

    return ProcessedAudio(
        pcm16_bytes=_from_signed_int16_array(cleaned),
        sample_rate_hz=target_sample_rate_hz,
        channels=1,
        duration_seconds=round(duration, 4),
        rms_level=rms,
        peak_level=peak,
        clipped_ratio=clipped_ratio,
        is_clipped=clipped_ratio > 0.01,
        source_format=fmt,
        source_sample_rate_hz=source_rate,
        source_channels=channels,
        normalized=did_normalize,
    )
