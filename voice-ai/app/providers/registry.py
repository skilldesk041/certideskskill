"""Lazy provider registry decoupling core services from concrete AI/telephony SDKs."""

from __future__ import annotations

from app.core.config import Settings
from app.engines.llm.base import LLMProvider
from app.engines.llm.registry import LLMProviderRegistry
from app.engines.stt.base import STTProvider
from app.engines.stt.manager import (
    STTMetricsCollector,
    build_stt_providers,
    resolve_active_stt_provider,
)
from app.engines.tts.base import TTSProvider
from app.engines.vad.base import VADProvider
from app.engines.vad.energy import EnergyVADProvider
from app.providers.telephony import DisabledTelephonyProvider, TelephonyProvider
from app.providers.unavailable import (
    UnavailableTTSProvider,
    UnavailableVADProvider,
)


class ProviderRegistry:
    """Lazily resolves configured providers; unconfigured ones explicitly report unavailable."""

    def __init__(self, settings: Settings) -> None:
        self._settings = settings
        self._stt_providers: dict[str, STTProvider] = build_stt_providers(settings)
        self.stt_metrics = STTMetricsCollector()
        self._stt: STTProvider | None = None
        self._tts: TTSProvider | None = None
        self._llm_registry = LLMProviderRegistry(settings)
        self._vad: VADProvider | None = None
        self._telephony: TelephonyProvider | None = None

    @property
    def llm_registry(self) -> LLMProviderRegistry:
        return self._llm_registry

    def get_stt_providers(self) -> dict[str, STTProvider]:
        return self._stt_providers

    def get_stt(self, provider_override: str | None = None) -> STTProvider:
        if provider_override:
            normalized = provider_override.strip().lower()
            if normalized in self._stt_providers:
                return self._stt_providers[normalized]
            return resolve_active_stt_provider(
                self._settings.model_copy(update={"voice_ai_stt_provider": normalized}),
                self._stt_providers,
            )
        if self._stt is None:
            self._stt = resolve_active_stt_provider(self._settings, self._stt_providers)
        return self._stt

    def get_tts(self) -> TTSProvider:
        if self._tts is None:
            name = self._settings.voice_ai_tts_provider
            reason = (
                "No TTS provider configured."
                if name == "none"
                else f"TTS adapter '{name}' is not installed."
            )
            self._tts = UnavailableTTSProvider(configured_name=name, reason=reason)
        return self._tts

    def get_llm(self, name: str | None = None) -> LLMProvider:
        return self._llm_registry.get(name)

    def get_vad(self) -> VADProvider:
        if self._vad is None:
            name = self._settings.voice_ai_vad_provider
            if name == "energy":
                self._vad = EnergyVADProvider(
                    speech_threshold=self._settings.voice_ai_vad_threshold
                )
            else:
                reason = (
                    "No VAD provider configured."
                    if name == "none"
                    else f"VAD adapter '{name}' is not installed."
                )
                self._vad = UnavailableVADProvider(configured_name=name, reason=reason)
        return self._vad

    def get_telephony(self) -> TelephonyProvider:
        if self._telephony is None:
            name = self._settings.voice_ai_telephony_provider
            if not self._settings.voice_ai_outbound_calling_enabled:
                reason = "Outbound calling is disabled by configuration."
            elif name == "none":
                reason = "No telephony provider configured."
            else:
                reason = f"Telephony adapter '{name}' is not installed."
            self._telephony = DisabledTelephonyProvider(configured_name=name, reason=reason)
        return self._telephony

    async def status_report(self) -> dict[str, dict[str, object]]:
        return {
            "stt": await self.get_stt().health_check(),
            "tts": await self.get_tts().health_check(),
            "llm": await self.get_llm().health_check(),
            "vad": await self.get_vad().health_check(),
            "telephony": await self.get_telephony().health_check(),
        }

    async def aclose(self) -> None:
        await self._llm_registry.aclose()
