"""Provider registry for configurable LLM adapters with zero silent paid fallbacks."""

from __future__ import annotations

from app.core.config import Settings
from app.engines.llm.base import LLMProvider, LLMProviderCapabilities
from app.engines.llm.gemini import GeminiLLMProvider
from app.engines.llm.ollama import OllamaLLMProvider
from app.engines.llm.openai_compat import OpenAICompatibleLLMProvider
from app.providers.unavailable import UnavailableLLMProvider

SUPPORTED_LLM_PROVIDERS: tuple[str, ...] = (
    "gemini",
    "openai",
    "openai_compatible",
    "ollama",
)


class LLMProviderRegistry:
    """Manages configured LLM adapters explicitly without silent fallback to paid providers."""

    def __init__(self, settings: Settings) -> None:
        self._settings = settings
        self._adapters: dict[str, LLMProvider] = {}
        self._init_adapters()

    def _init_adapters(self) -> None:
        self._adapters["gemini"] = GeminiLLMProvider(
            api_key=self._settings.gemini_api_key,
            model=self._settings.gemini_model,
            timeout_seconds=self._settings.voice_ai_llm_timeout_seconds,
        )
        self._adapters["openai"] = OpenAICompatibleLLMProvider(
            provider_name="openai",
            api_key=self._settings.openai_api_key,
            model=self._settings.openai_model,
            timeout_seconds=self._settings.voice_ai_llm_timeout_seconds,
            is_paid=True,
        )
        self._adapters["openai_compatible"] = OpenAICompatibleLLMProvider(
            provider_name="openai_compatible",
            api_key=self._settings.openai_compat_api_key,
            model=self._settings.openai_compat_model,
            base_url=self._settings.openai_compat_base_url,
            timeout_seconds=self._settings.voice_ai_llm_timeout_seconds,
            is_paid=self._settings.openai_compat_is_paid,
        )
        self._adapters["ollama"] = OllamaLLMProvider(
            base_url=self._settings.ollama_base_url,
            model=self._settings.ollama_model,
            timeout_seconds=self._settings.voice_ai_llm_timeout_seconds,
        )

    def register(self, name: str, provider: LLMProvider) -> None:
        """Register or override an adapter (useful for deterministic test doubles)."""
        self._adapters[name.strip().lower()] = provider

    def get_default_name(self) -> str:
        return self._settings.voice_ai_llm_provider

    def get(self, name: str | None = None) -> LLMProvider:
        target = (name or self._settings.voice_ai_llm_provider or "none").strip().lower()
        if target == "none":
            return UnavailableLLMProvider(
                configured_name="none",
                reason="No LLM provider configured.",
            )
        adapter = self._adapters.get(target)
        if adapter is None:
            return UnavailableLLMProvider(
                configured_name=target,
                reason=(
                    f"LLM provider '{target}' is not supported. "
                    f"Supported: {', '.join(SUPPORTED_LLM_PROVIDERS)}."
                ),
            )
        return adapter

    def list_providers(self) -> list[dict[str, object]]:
        items: list[dict[str, object]] = []
        default_name = self.get_default_name()
        for name, adapter in self._adapters.items():
            caps = self._extract_capabilities(name, adapter)
            items.append(
                {
                    "provider": name,
                    "configured_default": name == default_name,
                    "available": adapter.is_available,
                    "model": caps.model,
                    "is_local": caps.is_local,
                    "is_paid": caps.is_paid,
                    "endpoint_host": caps.endpoint_host,
                }
            )
        return items

    def list_capabilities(self) -> dict[str, dict[str, object]]:
        return {
            name: self._extract_capabilities(name, adapter).model_dump(mode="json")
            for name, adapter in self._adapters.items()
        }

    def _extract_capabilities(self, name: str, adapter: LLMProvider) -> LLMProviderCapabilities:
        caps_fn = getattr(adapter, "capabilities", None)
        if callable(caps_fn):
            result = caps_fn()
            if isinstance(result, LLMProviderCapabilities):
                return result
        return LLMProviderCapabilities(provider=name, model=getattr(adapter, "model", None))

    async def health_report(self) -> dict[str, dict[str, object]]:
        report: dict[str, dict[str, object]] = {}
        for name, adapter in self._adapters.items():
            report[name] = await adapter.health_check()
        return report

    async def aclose(self) -> None:
        for adapter in self._adapters.values():
            close_fn = getattr(adapter, "aclose", None)
            if callable(close_fn):
                await close_fn()
