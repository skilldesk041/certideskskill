"""Bidirectional telephony audio codecs (G.711 μ-law/A-law) & bounded JitterBuffer."""

from __future__ import annotations

import array
import sys
from collections import OrderedDict
from dataclasses import dataclass

from app.engines.stt.audio import resample_pcm16_linear

# Standard ITU-T G.711 μ-law parameters
_ULAW_BIAS = 0x84
_ULAW_CLIP = 32635


def _linear_to_ulaw_sample(sample: int) -> int:
    sign = 0x80 if sample < 0 else 0
    if sample < 0:
        sample = -sample
    if sample > _ULAW_CLIP:
        sample = _ULAW_CLIP
    sample += _ULAW_BIAS

    exponent = 7
    mask = 0x4000
    while (sample & mask) == 0 and exponent > 0:
        exponent -= 1
        mask >>= 1
    mantissa = (sample >> (exponent + 3)) & 0x0F
    return ~(sign | (exponent << 4) | mantissa) & 0xFF


def _ulaw_to_linear_sample(byte_val: int) -> int:
    val = ~byte_val & 0xFF
    sign = val & 0x80
    exponent = (val >> 4) & 0x07
    mantissa = val & 0x0F
    sample = ((mantissa << 3) + _ULAW_BIAS) << exponent
    sample -= _ULAW_BIAS
    return -sample if sign else sample


def _linear_to_alaw_sample(sample: int) -> int:
    sign = 0x00 if sample >= 0 else 0x80
    if sample < 0:
        sample = -sample - 1
    if sample > 32767:
        sample = 32767
    if sample >= 256:
        exponent = 7
        mask = 0x4000
        while (sample & mask) == 0 and exponent > 1:
            exponent -= 1
            mask >>= 1
        mantissa = (sample >> (exponent + 3)) & 0x0F
        aval = (exponent << 4) | mantissa
    else:
        aval = sample >> 4
    return (aval | sign) ^ 0x55


def _alaw_to_linear_sample(byte_val: int) -> int:
    val = byte_val ^ 0x55
    sign = val & 0x80
    exponent = (val >> 4) & 0x07
    mantissa = val & 0x0F
    if exponent == 0:
        sample = (mantissa << 4) + 8
    else:
        sample = ((mantissa << 4) + 0x108) << (exponent - 1)
    return -sample if sign else sample


_ULAW_DECODE_TABLE = [_ulaw_to_linear_sample(i) for i in range(256)]
_ALAW_DECODE_TABLE = [_alaw_to_linear_sample(i) for i in range(256)]


def encode_ulaw(pcm16_bytes: bytes) -> bytes:
    samples: array.array[int] = array.array("h")
    samples.frombytes(pcm16_bytes[: len(pcm16_bytes) - (len(pcm16_bytes) % 2)])
    if sys.byteorder != "little":
        samples.byteswap()
    return bytes(_linear_to_ulaw_sample(s) for s in samples)


def decode_ulaw(ulaw_bytes: bytes) -> bytes:
    out: array.array[int] = array.array("h", (_ULAW_DECODE_TABLE[b] for b in ulaw_bytes))
    if sys.byteorder != "little":
        out.byteswap()
    return out.tobytes()


def encode_alaw(pcm16_bytes: bytes) -> bytes:
    samples: array.array[int] = array.array("h")
    samples.frombytes(pcm16_bytes[: len(pcm16_bytes) - (len(pcm16_bytes) % 2)])
    if sys.byteorder != "little":
        samples.byteswap()
    return bytes(_linear_to_alaw_sample(s) for s in samples)


def decode_alaw(alaw_bytes: bytes) -> bytes:
    out: array.array[int] = array.array("h", (_ALAW_DECODE_TABLE[b] for b in alaw_bytes))
    if sys.byteorder != "little":
        out.byteswap()
    return out.tobytes()


def resample_telephony_to_internal(pcm16_8k: bytes) -> bytes:
    """Upsample 8 kHz telephony PCM16 to 16 kHz internal STT PCM16."""
    samples: array.array[int] = array.array("h")
    samples.frombytes(pcm16_8k[: len(pcm16_8k) - (len(pcm16_8k) % 2)])
    if sys.byteorder != "little":
        samples.byteswap()
    up = resample_pcm16_linear(samples, 8000, 16000)
    if sys.byteorder != "little":
        up.byteswap()
    return up.tobytes()


def resample_internal_to_telephony(pcm16_16k: bytes) -> bytes:
    """Downsample 16 kHz internal TTS PCM16 to 8 kHz telephony PCM16."""
    samples: array.array[int] = array.array("h")
    samples.frombytes(pcm16_16k[: len(pcm16_16k) - (len(pcm16_16k) % 2)])
    if sys.byteorder != "little":
        samples.byteswap()
    down = resample_pcm16_linear(samples, 16000, 8000)
    if sys.byteorder != "little":
        down.byteswap()
    return down.tobytes()


@dataclass
class JitterBuffer:
    """Bounded sequence-ordered jitter buffer with loss & duplicate tracking."""

    max_frames: int = 32
    _frames: OrderedDict[int, bytes] | None = None
    next_expected_seq: int = 0
    packets_received: int = 0
    packets_dropped_overflow: int = 0
    packets_duplicate: int = 0
    packets_lost: int = 0

    def __post_init__(self) -> None:
        self._frames = OrderedDict()

    def push(self, seq: int, frame: bytes) -> bool:
        assert self._frames is not None
        if seq < self.next_expected_seq or seq in self._frames:
            self.packets_duplicate += 1
            return False
        self.packets_received += 1
        while len(self._frames) >= self.max_frames:
            self._frames.popitem(last=False)
            self.packets_dropped_overflow += 1
        self._frames[seq] = frame
        return True

    def pop_next(self) -> bytes | None:
        assert self._frames is not None
        if not self._frames:
            return None
        if self.next_expected_seq in self._frames:
            frame = self._frames.pop(self.next_expected_seq)
            self.next_expected_seq += 1
            return frame
        # If buffer holds higher seqs beyond half capacity, skip missing packet
        smallest = min(self._frames.keys())
        if len(self._frames) >= max(2, self.max_frames // 2):
            self.packets_lost += max(0, smallest - self.next_expected_seq)
            frame = self._frames.pop(smallest)
            self.next_expected_seq = smallest + 1
            return frame
        return None

    def clear(self) -> None:
        if self._frames is not None:
            self._frames.clear()
        self.next_expected_seq = 0

    def stats(self) -> dict[str, int]:
        return {
            "buffered": len(self._frames) if self._frames else 0,
            "received": self.packets_received,
            "duplicate": self.packets_duplicate,
            "dropped_overflow": self.packets_dropped_overflow,
            "lost": self.packets_lost,
        }
