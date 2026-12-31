"""Phase 2 tests for audio pipeline, VAD, multilingual STT providers, API, and WS streaming."""

from __future__ import annotations

import base64
import math
import struct

import pytest
from app.core.exceptions import ProviderUnavailableError, VoiceAIError
from app.engines.stt.audio import (
    pcm16_to_wav_bytes,
    process_audio_bytes,
)
from app.engines.stt.base import TranscriptionResult
from app.engines.stt.hardware import detect_hardware
from app.engines.stt.openai_whisper_provider import OpenAIWhisperAPIProvider
from app.engines.stt.vocabulary import build_initial_prompt, normalize_transcript_text
from app.engines.vad.energy import EnergyVADProvider, UtteranceSegmenter
from fastapi.testclient import TestClient


def _synth_sine_pcm16(
    duration_seconds: float,
    sample_rate_hz: int = 16000,
    freq_hz: float = 440.0,
    amplitude: float = 0.5,
) -> bytes:
    total = int(sample_rate_hz * duration_seconds)
    frames = [
        int(max(-32767, min(32767, math.sin(2.0 * math.pi * freq_hz * i / sample_rate_hz) * amplitude * 32767)))
        for i in range(total)
    ]
    return struct.pack(f"<{len(frames)}h", *frames)


def _synth_silence_pcm16(duration_seconds: float, sample_rate_hz: int = 16000) -> bytes:
    return b"\x00\x00" * int(sample_rate_hz * duration_seconds)


class _DeterministicSTTStub:
    """Deterministic unit-test double (never used in production)."""

    name = "stub_stt"

    def __init__(self, text: str, language: str) -> None:
        self._text = text
        self._language = language

    @property
    def is_available(self) -> bool:
        return True

    async def health_check(self) -> dict[str, object]:
        return {"provider": self.name, "available": True, "is_test_double": True}

    async def transcribe(
        self,
        audio_bytes: bytes,
        *,
        sample_rate_hz: int = 16000,
        language_hint: str | None = None,
    ) -> TranscriptionResult:
        duration = (len(audio_bytes) / 2) / sample_rate_hz
        return TranscriptionResult(
            text=self._text,
            raw_text=self._text,
            normalized_text=normalize_transcript_text(self._text),
            language=language_hint if language_hint and language_hint != "auto" else self._language,
            is_final=True,
            is_streaming_native=False,
            provider=self.name,
            model="synthetic-stub",
            audio_duration_seconds=round(duration, 4),
            processing_duration_ms=1.5,
            real_time_factor=round(0.0015 / max(duration, 0.001), 4),
            estimated_cost_usd=0.0,
            financial_verification_required=True,
        )


def test_hardware_detection_reports_cpu_profile() -> None:
    profile = detect_hardware()
    assert profile.logical_cores >= 1
    assert profile.disk_free_gb > 0
    assert "cpu-energy-vad" in profile.supported_backends
    assert profile.recommended_model in {"tiny", "base", "small"}


def test_audio_pipeline_resamples_8khz_to_16khz_and_validates() -> None:
    pcm8k = _synth_sine_pcm16(0.5, sample_rate_hz=8000, amplitude=0.4)
    wav8k = pcm16_to_wav_bytes(pcm8k, sample_rate_hz=8000)
    processed = process_audio_bytes(wav8k, filename="telephony.wav", target_sample_rate_hz=16000)
    assert processed.source_format == "wav"
    assert processed.source_sample_rate_hz == 8000
    assert processed.sample_rate_hz == 16000
    assert abs(processed.duration_seconds - 0.5) < 0.02
    assert len(processed.pcm16_bytes) > len(pcm8k)

    with pytest.raises(VoiceAIError) as empty_err:
        process_audio_bytes(b"")
    assert empty_err.value.code == "EMPTY_AUDIO"

    with pytest.raises(VoiceAIError) as webm_err:
        process_audio_bytes(b"\x1a\x45\xdf\xa3" + b"\x00" * 32, filename="mic.webm")
    assert webm_err.value.code == "AUDIO_DECODER_UNAVAILABLE"


def test_audio_pipeline_detects_clipping() -> None:
    clipped_pcm = _synth_sine_pcm16(0.2, sample_rate_hz=16000, amplitude=1.0)
    wav_data = pcm16_to_wav_bytes(clipped_pcm, sample_rate_hz=16000)
    processed = process_audio_bytes(wav_data, normalize=False)
    assert processed.peak_level >= 0.99


@pytest.mark.asyncio
async def test_energy_vad_and_utterance_segmenter() -> None:
    vad = EnergyVADProvider(speech_threshold=0.02)
    silence = _synth_silence_pcm16(0.2)
    tone = _synth_sine_pcm16(0.2, amplitude=0.4)
    assert (await vad.detect_speech(silence)).speech_detected is False
    assert (await vad.detect_speech(tone)).speech_detected is True

    segmenter = UtteranceSegmenter(
        sample_rate_hz=16000,
        speech_threshold=0.02,
        min_speech_ms=200,
        silence_timeout_ms=300,
        pre_roll_chunks=2,
    )
    assert segmenter.process_chunk(_synth_silence_pcm16(0.1)) == []
    events = segmenter.process_chunk(_synth_sine_pcm16(0.25, amplitude=0.4))
    assert any(e.event_type == "speech_started" for e in events)

    end_events = segmenter.process_chunk(_synth_silence_pcm16(0.35))
    assert any(e.event_type == "speech_ended" and e.audio_bytes for e in end_events)


def test_multilingual_vocabulary_and_unicode_normalization() -> None:
    prompt_hi = build_initial_prompt("hi")
    assert "pending fees" in prompt_hi
    assert "संस्थान" in prompt_hi
    raw = "  मेरी   pending fees  5000 रुपये है  "
    assert normalize_transcript_text(raw) == "मेरी pending fees 5000 रुपये है"


@pytest.mark.asyncio
async def test_paid_openai_whisper_disabled_by_default() -> None:
    adapter = OpenAIWhisperAPIProvider(api_key="sk-test", allow_paid_api=False)
    assert adapter.is_available is False
    with pytest.raises(ProviderUnavailableError, match="disabled"):
        await adapter.transcribe(_synth_sine_pcm16(0.1))


def test_stt_endpoints_and_stub_transcription(
    client: TestClient,
    super_admin_token: str,
) -> None:
    headers = {"Authorization": f"Bearer {super_admin_token}"}
    assert client.get("/api/v1/stt/providers").status_code == 401

    caps = client.get("/api/v1/stt/capabilities", headers=headers)
    assert caps.status_code == 200
    assert "hi" in caps.json()["data"]["supported_languages"]
    assert "hinglish" in caps.json()["data"]["supported_languages"]

    # Register deterministic stub provider for unit test verification
    stub = _DeterministicSTTStub("Meri pending fees kal jama karunga", "hi")
    client.app.state.providers._stt_providers["stub_stt"] = stub

    wav_bytes = pcm16_to_wav_bytes(_synth_sine_pcm16(0.3, amplitude=0.4))
    res = client.post(
        "/api/v1/stt/transcribe",
        headers=headers,
        json={
            "audio_base64": base64.b64encode(wav_bytes).decode("ascii"),
            "filename": "hinglish_sample.wav",
            "language": "hinglish",
            "provider": "stub_stt",
        },
    )
    assert res.status_code == 200
    tr = res.json()["data"]["transcription"]
    assert tr["text"] == "Meri pending fees kal jama karunga"
    assert tr["financial_verification_required"] is True

    metrics = client.get("/api/v1/stt/metrics", headers=headers)
    assert metrics.status_code == 200
    assert metrics.json()["data"]["requests_succeeded"] == 1


def test_websocket_dotted_stt_streaming_and_out_of_order(
    client: TestClient,
    super_admin_token: str,
) -> None:
    stub = _DeterministicSTTStub("Please send the receipt for my installment", "en")
    client.app.state.providers._stt_providers["stub_stt"] = stub

    created = client.post(
        "/api/v1/sessions",
        headers={"Authorization": f"Bearer {super_admin_token}"},
        json={"purpose": "stt_ws_test"},
    )
    session_id = created.json()["data"]["session_id"]
    ws_url = f"/api/v1/voice/stream?session_id={session_id}&token={super_admin_token}"

    speech_b64 = base64.b64encode(_synth_sine_pcm16(0.3, amplitude=0.4)).decode("ascii")
    with client.websocket_connect(ws_url) as ws:
        assert ws.receive_json()["type"] == "connected"

        ws.send_json(
            {
                "type": "audio.start",
                "payload": {"language": "en", "provider": "stub_stt", "silence_timeout_ms": 200},
            }
        )
        assert ws.receive_json()["type"] == "state_changed"

        ws.send_json({"type": "audio.chunk", "seq": 1, "payload": {"pcm16_base64": speech_b64}})
        assert ws.receive_json()["type"] == "speech.started"

        # Duplicate seq rejected explicitly
        ws.send_json({"type": "audio.chunk", "seq": 1, "payload": {"pcm16_base64": speech_b64}})
        dup_err = ws.receive_json()
        assert dup_err["type"] == "error"
        assert dup_err["payload"]["code"] == "OUT_OF_ORDER_CHUNK"

        ws.send_json({"type": "audio.end"})
        assert ws.receive_json()["type"] == "speech.ended"
        final_ev = ws.receive_json()
        assert final_ev["type"] == "transcription.final"
        assert final_ev["payload"]["text"] == "Please send the receipt for my installment"
        assert final_ev["payload"]["financial_verification_required"] is True
        assert ws.receive_json()["type"] == "session.metrics"

        ws.send_json({"type": "stop"})
        stop_events = {ws.receive_json()["type"], ws.receive_json()["type"]}
        assert stop_events == {"session.completed", "session_ended"}
