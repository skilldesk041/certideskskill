"""Modular local and cloud TTS provider adapters (zero fake success, opt-in paid APIs)."""

from __future__ import annotations

import asyncio
import base64
import importlib.util
import shutil
import time
import wave
import io
from xml.sax.saxutils import escape as xml_escape

import httpx

from app.core.exceptions import ProviderUnavailableError
from app.engines.tts.base import SynthesisResult, VoiceConfig, VoiceInfo


def _estimate_wav_duration_ms(audio_bytes: bytes) -> int | None:
    try:
        with wave.open(io.BytesIO(audio_bytes), "rb") as wf:
            frames = wf.getnframes()
            rate = wf.getframerate()
            if rate > 0:
                return int(round((frames / rate) * 1000))
    except Exception:
        return None
    return None


class PiperLocalTTSProvider:
    """Lightweight CPU-only local Piper TTS adapter (reports unavailable if not installed)."""

    name = "piper"

    def __init__(
        self,
        *,
        model_path: str | None = None,
        max_concurrency: int = 1,
        timeout_seconds: float = 20.0,
    ) -> None:
        self._model_path = model_path
        self._timeout_seconds = timeout_seconds
        self._semaphore = asyncio.Semaphore(max(1, max_concurrency))

    @property
    def runtime_installed(self) -> bool:
        return (
            importlib.util.find_spec("piper") is not None
            or shutil.which("piper") is not None
        )

    @property
    def is_available(self) -> bool:
        return bool(self.runtime_installed and self._model_path)

    async def health_check(self) -> dict[str, object]:
        reason: str | None = None
        if not self.runtime_installed:
            reason = "Piper runtime is not installed on this machine."
        elif not self._model_path:
            reason = "VOICE_AI_PIPER_MODEL_PATH is not configured."
        return {
            "provider": self.name,
            "available": self.is_available,
            "is_local": True,
            "is_paid": False,
            "model_path_configured": bool(self._model_path),
            "supported_languages": ["en", "hi"],
            "supports_streaming_native": False,
            "reason": reason,
        }

    async def list_voices(self) -> list[VoiceInfo]:
        if not self.is_available:
            return []
        return [
            VoiceInfo(
                voice_id="piper-default",
                name="Piper Local Voice",
                provider=self.name,
                languages=["en", "hi"],
                is_local=True,
                is_paid=False,
                pricing_usd_per_1k_chars=0.0,
                supports_streaming_native=False,
                notes="Local CPU ONNX voice (requires compatible model file).",
            )
        ]

    async def synthesize(
        self,
        text: str,
        *,
        voice_id: str | None = None,
        language: str = "en-IN",
        config: VoiceConfig | None = None,
    ) -> SynthesisResult:
        if not self.is_available:
            raise ProviderUnavailableError(
                "tts",
                self.name,
                "Piper local runtime or VOICE_AI_PIPER_MODEL_PATH is not configured.",
            )
        piper_bin = shutil.which("piper")
        if not piper_bin or not self._model_path:
            raise ProviderUnavailableError(
                "tts",
                self.name,
                "Piper CLI executable not found in PATH.",
            )
        async with self._semaphore:
            started = time.perf_counter()
            proc = await asyncio.create_subprocess_exec(
                piper_bin,
                "--model",
                self._model_path,
                "--output_file",
                "-",
                stdin=asyncio.subprocess.PIPE,
                stdout=asyncio.subprocess.PIPE,
                stderr=asyncio.subprocess.PIPE,
            )
            try:
                stdout, _stderr = await asyncio.wait_for(
                    proc.communicate(input=text.encode("utf-8")),
                    timeout=self._timeout_seconds,
                )
            except TimeoutError as exc:
                proc.kill()
                raise ProviderUnavailableError(
                    "tts", self.name, f"Piper synthesis timed out after {self._timeout_seconds}s."
                ) from exc
            elapsed_ms = round((time.perf_counter() - started) * 1000, 2)
            if proc.returncode != 0 or not stdout:
                raise ProviderUnavailableError("tts", self.name, "Piper exited with error.")
            dur_ms = _estimate_wav_duration_ms(stdout)
            rtf = round(elapsed_ms / dur_ms, 4) if dur_ms else None
            return SynthesisResult(
                audio_bytes=stdout,
                content_type="audio/wav",
                sample_rate_hz=22050,
                duration_ms=dur_ms,
                provider=self.name,
                model=self._model_path,
                voice_id=voice_id or "piper-default",
                language=language,
                raw_text=text,
                normalized_text=text,
                characters=len(text),
                processing_duration_ms=elapsed_ms,
                time_to_first_audio_ms=elapsed_ms,
                real_time_factor=rtf,
                estimated_cost_usd=0.0,
            )


class SarvamTTSProvider:
    """Opt-in Sarvam AI Bulbul TTS adapter (official REST contract for hi-IN / en-IN)."""

    name = "sarvam"

    def __init__(
        self,
        *,
        api_key: str | None = None,
        model: str = "bulbul:v2",
        allow_paid_api: bool = False,
        timeout_seconds: float = 20.0,
    ) -> None:
        self._api_key = api_key
        self._model = model
        self._allow_paid_api = allow_paid_api
        self._timeout_seconds = timeout_seconds

    @property
    def is_available(self) -> bool:
        return bool(self._allow_paid_api and self._api_key)

    async def health_check(self) -> dict[str, object]:
        reason: str | None = None
        if not self._allow_paid_api:
            reason = "Paid TTS API disabled (set VOICE_AI_TTS_ALLOW_PAID_API=true)."
        elif not self._api_key:
            reason = "SARVAM_API_KEY is not configured."
        return {
            "provider": self.name,
            "available": self.is_available,
            "model": self._model,
            "is_local": False,
            "is_paid": True,
            "supported_languages": ["hi-IN", "en-IN", "hinglish"],
            "supports_streaming_native": False,
            "reason": reason,
        }

    async def list_voices(self) -> list[VoiceInfo]:
        return [
            VoiceInfo(
                voice_id="anushka",
                name="Anushka (Indian Hindi/English)",
                provider=self.name,
                languages=["hi-IN", "en-IN", "hinglish"],
                gender="female",
                is_local=False,
                is_paid=True,
                supports_pitch=True,
            ),
            VoiceInfo(
                voice_id="abhilash",
                name="Abhilash (Indian Hindi/English)",
                provider=self.name,
                languages=["hi-IN", "en-IN", "hinglish"],
                gender="male",
                is_local=False,
                is_paid=True,
                supports_pitch=True,
            ),
        ]

    async def synthesize(
        self,
        text: str,
        *,
        voice_id: str | None = None,
        language: str = "hi-IN",
        config: VoiceConfig | None = None,
    ) -> SynthesisResult:
        if not self.is_available:
            raise ProviderUnavailableError("tts", self.name, "Sarvam TTS is disabled or missing key.")
        cfg = config or VoiceConfig(voice_id=voice_id, language=language)
        target_lang = "en-IN" if language.lower().startswith("en") else "hi-IN"
        started = time.perf_counter()
        async with httpx.AsyncClient(timeout=self._timeout_seconds) as client:
            try:
                res = await client.post(
                    "https://api.sarvam.ai/text-to-speech",
                    headers={"api-subscription-key": self._api_key or ""},
                    json={
                        "inputs": [text],
                        "target_language_code": target_lang,
                        "speaker": voice_id or cfg.voice_id or "anushka",
                        "model": self._model,
                        "pace": cfg.speed,
                        "pitch": max(-0.75, min(0.75, cfg.pitch / 10.0)),
                    },
                )
            except httpx.HTTPError as exc:
                raise ProviderUnavailableError(
                    "tts", self.name, f"Sarvam network error ({type(exc).__name__})."
                ) from exc
        if res.status_code >= 400:
            raise ProviderUnavailableError("tts", self.name, f"Sarvam returned HTTP {res.status_code}.")
        audios = res.json().get("audios") or []
        if not audios:
            raise ProviderUnavailableError("tts", self.name, "Sarvam returned empty audio.")
        audio_bytes = base64.b64decode(audios[0])
        elapsed_ms = round((time.perf_counter() - started) * 1000, 2)
        dur_ms = _estimate_wav_duration_ms(audio_bytes)
        return SynthesisResult(
            audio_bytes=audio_bytes,
            content_type="audio/wav",
            sample_rate_hz=22050,
            duration_ms=dur_ms,
            provider=self.name,
            model=self._model,
            voice_id=voice_id or cfg.voice_id or "anushka",
            language=target_lang,
            raw_text=text,
            normalized_text=text,
            characters=len(text),
            processing_duration_ms=elapsed_ms,
            time_to_first_audio_ms=elapsed_ms,
            real_time_factor=round(elapsed_ms / dur_ms, 4) if dur_ms else None,
            estimated_cost_usd=0.0,
            cost_is_estimate=True,
        )


class OpenAITTSProvider:
    """Opt-in OpenAI TTS adapter (/v1/audio/speech)."""

    name = "openai_tts"
    USD_PER_1K_CHARS = 0.015

    def __init__(
        self,
        *,
        api_key: str | None = None,
        base_url: str = "https://api.openai.com/v1",
        model: str = "tts-1",
        allow_paid_api: bool = False,
        timeout_seconds: float = 20.0,
    ) -> None:
        self._api_key = api_key
        self._base_url = base_url.rstrip("/")
        self._model = model
        self._allow_paid_api = allow_paid_api
        self._timeout_seconds = timeout_seconds

    @property
    def is_available(self) -> bool:
        return bool(self._allow_paid_api and self._api_key)

    async def health_check(self) -> dict[str, object]:
        reason: str | None = None
        if not self._allow_paid_api:
            reason = "Paid TTS API disabled (set VOICE_AI_TTS_ALLOW_PAID_API=true)."
        elif not self._api_key:
            reason = "OPENAI_API_KEY is not configured."
        return {
            "provider": self.name,
            "available": self.is_available,
            "model": self._model,
            "is_local": False,
            "is_paid": True,
            "pricing_usd_per_1k_chars": self.USD_PER_1K_CHARS,
            "supported_languages": ["en", "hi", "hinglish"],
            "supports_streaming_native": False,
            "reason": reason,
        }

    async def list_voices(self) -> list[VoiceInfo]:
        return [
            VoiceInfo(
                voice_id=v,
                name=v.capitalize(),
                provider=self.name,
                languages=["en", "hi", "hinglish"],
                is_local=False,
                is_paid=True,
                pricing_usd_per_1k_chars=self.USD_PER_1K_CHARS,
            )
            for v in ("alloy", "nova", "shimmer", "echo")
        ]

    async def synthesize(
        self,
        text: str,
        *,
        voice_id: str | None = None,
        language: str = "en-IN",
        config: VoiceConfig | None = None,
    ) -> SynthesisResult:
        if not self.is_available:
            raise ProviderUnavailableError("tts", self.name, "OpenAI TTS disabled or missing key.")
        cfg = config or VoiceConfig(voice_id=voice_id, language=language)
        fmt = "wav" if cfg.output_format == "wav" else "mp3"
        started = time.perf_counter()
        async with httpx.AsyncClient(timeout=self._timeout_seconds) as client:
            try:
                res = await client.post(
                    f"{self._base_url}/audio/speech",
                    headers={"Authorization": f"Bearer {self._api_key}"},
                    json={
                        "model": self._model,
                        "input": text,
                        "voice": voice_id or cfg.voice_id or "alloy",
                        "response_format": fmt,
                        "speed": cfg.speed,
                    },
                )
            except httpx.HTTPError as exc:
                raise ProviderUnavailableError(
                    "tts", self.name, f"OpenAI TTS network error ({type(exc).__name__})."
                ) from exc
        if res.status_code >= 400:
            raise ProviderUnavailableError("tts", self.name, f"OpenAI TTS HTTP {res.status_code}.")
        elapsed_ms = round((time.perf_counter() - started) * 1000, 2)
        dur_ms = _estimate_wav_duration_ms(res.content) if fmt == "wav" else None
        est_cost = round((len(text) / 1000.0) * self.USD_PER_1K_CHARS, 6)
        return SynthesisResult(
            audio_bytes=res.content,
            content_type="audio/wav" if fmt == "wav" else "audio/mpeg",
            sample_rate_hz=24000,
            duration_ms=dur_ms,
            provider=self.name,
            model=self._model,
            voice_id=voice_id or cfg.voice_id or "alloy",
            language=language,
            raw_text=text,
            normalized_text=text,
            characters=len(text),
            processing_duration_ms=elapsed_ms,
            time_to_first_audio_ms=elapsed_ms,
            real_time_factor=round(elapsed_ms / dur_ms, 4) if dur_ms else None,
            estimated_cost_usd=est_cost,
            cost_is_estimate=True,
        )


class ElevenLabsTTSProvider:
    """Opt-in ElevenLabs multilingual TTS adapter."""

    name = "elevenlabs"

    def __init__(
        self,
        *,
        api_key: str | None = None,
        model: str = "eleven_multilingual_v2",
        default_voice_id: str | None = None,
        allow_paid_api: bool = False,
        timeout_seconds: float = 20.0,
    ) -> None:
        self._api_key = api_key
        self._model = model
        self._default_voice_id = default_voice_id
        self._allow_paid_api = allow_paid_api
        self._timeout_seconds = timeout_seconds

    @property
    def is_available(self) -> bool:
        return bool(self._allow_paid_api and self._api_key and self._default_voice_id)

    async def health_check(self) -> dict[str, object]:
        reason: str | None = None
        if not self._allow_paid_api:
            reason = "Paid TTS API disabled (set VOICE_AI_TTS_ALLOW_PAID_API=true)."
        elif not self._api_key:
            reason = "ELEVENLABS_API_KEY is not configured."
        elif not self._default_voice_id:
            reason = "ELEVENLABS_VOICE_ID is not configured."
        return {
            "provider": self.name,
            "available": self.is_available,
            "model": self._model,
            "is_local": False,
            "is_paid": True,
            "supported_languages": ["en", "hi", "hinglish"],
            "supports_streaming_native": True,
            "reason": reason,
        }

    async def list_voices(self) -> list[VoiceInfo]:
        if not self._default_voice_id:
            return []
        return [
            VoiceInfo(
                voice_id=self._default_voice_id,
                name="ElevenLabs Configured Voice",
                provider=self.name,
                languages=["en", "hi", "hinglish"],
                is_local=False,
                is_paid=True,
                supports_streaming_native=True,
            )
        ]

    async def synthesize(
        self,
        text: str,
        *,
        voice_id: str | None = None,
        language: str = "en-IN",
        config: VoiceConfig | None = None,
    ) -> SynthesisResult:
        if not self.is_available:
            raise ProviderUnavailableError(
                "tts", self.name, "ElevenLabs disabled or missing credentials."
            )
        vid = voice_id or self._default_voice_id
        started = time.perf_counter()
        async with httpx.AsyncClient(timeout=self._timeout_seconds) as client:
            res = await client.post(
                f"https://api.elevenlabs.io/v1/text-to-speech/{vid}",
                headers={"xi-api-key": self._api_key or "", "Accept": "audio/mpeg"},
                json={"text": text, "model_id": self._model},
            )
        if res.status_code >= 400:
            raise ProviderUnavailableError("tts", self.name, f"ElevenLabs HTTP {res.status_code}.")
        elapsed_ms = round((time.perf_counter() - started) * 1000, 2)
        return SynthesisResult(
            audio_bytes=res.content,
            content_type="audio/mpeg",
            sample_rate_hz=44100,
            provider=self.name,
            model=self._model,
            voice_id=vid,
            language=language,
            raw_text=text,
            normalized_text=text,
            characters=len(text),
            processing_duration_ms=elapsed_ms,
            time_to_first_audio_ms=elapsed_ms,
            estimated_cost_usd=0.0,
            cost_is_estimate=True,
        )


class AzureSpeechTTSProvider:
    """Opt-in Azure Cognitive Services Speech SSML TTS adapter."""

    name = "azure_speech"

    def __init__(
        self,
        *,
        api_key: str | None = None,
        region: str | None = None,
        allow_paid_api: bool = False,
        timeout_seconds: float = 20.0,
    ) -> None:
        self._api_key = api_key
        self._region = region
        self._allow_paid_api = allow_paid_api
        self._timeout_seconds = timeout_seconds

    @property
    def is_available(self) -> bool:
        return bool(self._allow_paid_api and self._api_key and self._region)

    async def health_check(self) -> dict[str, object]:
        reason: str | None = None
        if not self._allow_paid_api:
            reason = "Paid TTS API disabled (set VOICE_AI_TTS_ALLOW_PAID_API=true)."
        elif not self._api_key or not self._region:
            reason = "AZURE_SPEECH_KEY and AZURE_SPEECH_REGION are required."
        return {
            "provider": self.name,
            "available": self.is_available,
            "is_local": False,
            "is_paid": True,
            "region": self._region,
            "supported_languages": ["en-IN", "hi-IN"],
            "supports_streaming_native": False,
            "reason": reason,
        }

    async def list_voices(self) -> list[VoiceInfo]:
        return [
            VoiceInfo(
                voice_id="hi-IN-SwaraNeural",
                name="Swara (Hindi India)",
                provider=self.name,
                languages=["hi-IN"],
                gender="female",
                is_paid=True,
                supports_pitch=True,
            ),
            VoiceInfo(
                voice_id="en-IN-NeerjaNeural",
                name="Neerja (English India)",
                provider=self.name,
                languages=["en-IN"],
                gender="female",
                is_paid=True,
                supports_pitch=True,
            ),
        ]

    async def synthesize(
        self,
        text: str,
        *,
        voice_id: str | None = None,
        language: str = "hi-IN",
        config: VoiceConfig | None = None,
    ) -> SynthesisResult:
        if not self.is_available:
            raise ProviderUnavailableError(
                "tts", self.name, "Azure Speech disabled or missing credentials."
            )
        vid = voice_id or ("en-IN-NeerjaNeural" if language.startswith("en") else "hi-IN-SwaraNeural")
        lang_tag = "en-IN" if language.startswith("en") else "hi-IN"
        ssml = (
            f"<speak version='1.0' xml:lang='{lang_tag}'>"
            f"<voice xml:lang='{lang_tag}' name='{xml_escape(vid)}'>{xml_escape(text)}</voice>"
            f"</speak>"
        )
        url = f"https://{self._region}.tts.speech.microsoft.com/cognitiveservices/v1"
        started = time.perf_counter()
        async with httpx.AsyncClient(timeout=self._timeout_seconds) as client:
            res = await client.post(
                url,
                headers={
                    "Ocp-Apim-Subscription-Key": self._api_key or "",
                    "Content-Type": "application/ssml+xml",
                    "X-Microsoft-OutputFormat": "riff-16khz-16bit-mono-pcm",
                },
                content=ssml.encode("utf-8"),
            )
        if res.status_code >= 400:
            raise ProviderUnavailableError("tts", self.name, f"Azure Speech HTTP {res.status_code}.")
        elapsed_ms = round((time.perf_counter() - started) * 1000, 2)
        dur_ms = _estimate_wav_duration_ms(res.content)
        return SynthesisResult(
            audio_bytes=res.content,
            content_type="audio/wav",
            sample_rate_hz=16000,
            duration_ms=dur_ms,
            provider=self.name,
            voice_id=vid,
            language=lang_tag,
            raw_text=text,
            normalized_text=text,
            characters=len(text),
            processing_duration_ms=elapsed_ms,
            time_to_first_audio_ms=elapsed_ms,
            real_time_factor=round(elapsed_ms / dur_ms, 4) if dur_ms else None,
            estimated_cost_usd=0.0,
            cost_is_estimate=True,
        )
