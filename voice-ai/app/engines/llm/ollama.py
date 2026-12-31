"""Ollama local inference server adapter (never auto-downloads models or falls back to paid)."""

from __future__ import annotations

import json
import time
from collections.abc import AsyncIterator
from typing import Any
from urllib.parse import urlparse

import httpx

from app.core.exceptions import ProviderUnavailableError
from app.engines.llm.base import (
    LLMCompletionResult,
    LLMMessage,
    LLMProviderCapabilities,
    LLMStreamChunk,
)
from app.engines.llm.pricing import build_usage, estimate_tokens_from_text

DEFAULT_OLLAMA_BASE_URL = "http://127.0.0.1:11434"


class OllamaLLMProvider:
    """Adapter for local Ollama server using official /api/chat and /api/tags endpoints."""

    name = "ollama"

    def __init__(
        self,
        *,
        base_url: str = DEFAULT_OLLAMA_BASE_URL,
        model: str = "qwen2.5:3b",
        timeout_seconds: float = 30.0,
        client: httpx.AsyncClient | None = None,
    ) -> None:
        self._base_url = base_url.rstrip("/")
        self.model = model.strip() or "qwen2.5:3b"
        self._timeout = timeout_seconds
        self._external_client = client
        self._client: httpx.AsyncClient | None = client

    @property
    def _endpoint_host(self) -> str | None:
        try:
            return urlparse(self._base_url).netloc or None
        except ValueError:
            return None

    @property
    def is_available(self) -> bool:
        return bool(self._base_url)

    def _get_client(self) -> httpx.AsyncClient:
        if self._client is None:
            self._client = httpx.AsyncClient(timeout=httpx.Timeout(self._timeout))
        return self._client

    async def aclose(self) -> None:
        if self._client is not None and self._external_client is None:
            await self._client.aclose()
            self._client = None

    def capabilities(self) -> LLMProviderCapabilities:
        return LLMProviderCapabilities(
            provider=self.name,
            model=self.model,
            supports_streaming=True,
            supports_tool_calling=False,
            supports_structured_output=True,
            supports_usage_reporting=True,
            is_local=True,
            is_paid=False,
            endpoint_host=self._endpoint_host,
        )

    async def health_check(self) -> dict[str, object]:
        started = time.perf_counter()
        url = f"{self._base_url}/api/tags"
        try:
            res = await self._get_client().get(url)
            latency_ms = round((time.perf_counter() - started) * 1000, 2)
            if res.status_code != 200:
                return {
                    "provider": self.name,
                    "available": False,
                    "model": self.model,
                    "is_local": True,
                    "is_paid": False,
                    "endpoint_host": self._endpoint_host,
                    "latency_ms": latency_ms,
                    "reason": f"Ollama returned HTTP {res.status_code}.",
                }
            data = res.json()
            models = [str(m.get("name", "")) for m in data.get("models") or [] if m.get("name")]
            has_model = any(m == self.model or m.startswith(f"{self.model}:") for m in models)
            if not has_model:
                return {
                    "provider": self.name,
                    "available": False,
                    "model": self.model,
                    "is_local": True,
                    "is_paid": False,
                    "endpoint_host": self._endpoint_host,
                    "latency_ms": latency_ms,
                    "checked_models": models,
                    "reason": (
                        f"Configured model '{self.model}' is not pulled on local Ollama server. "
                        "Automatic downloads are disabled."
                    ),
                }
            return {
                "provider": self.name,
                "available": True,
                "model": self.model,
                "is_local": True,
                "is_paid": False,
                "endpoint_host": self._endpoint_host,
                "latency_ms": latency_ms,
                "checked_models": models,
            }
        except httpx.HTTPError as exc:
            return {
                "provider": self.name,
                "available": False,
                "model": self.model,
                "is_local": True,
                "is_paid": False,
                "endpoint_host": self._endpoint_host,
                "reason": f"Local Ollama server unreachable: {type(exc).__name__}",
            }

    async def generate(
        self,
        messages: list[LLMMessage],
        *,
        max_tokens: int = 256,
        temperature: float = 0.2,
        response_format_json: bool = False,
    ) -> LLMCompletionResult:
        started = time.perf_counter()
        url = f"{self._base_url}/api/chat"
        payload: dict[str, Any] = {
            "model": self.model,
            "messages": [{"role": m.role, "content": m.content} for m in messages],
            "stream": False,
            "options": {"num_predict": max_tokens, "temperature": temperature},
        }
        if response_format_json:
            payload["format"] = "json"
        try:
            res = await self._get_client().post(url, json=payload)
            res.raise_for_status()
            data = res.json()
        except httpx.TimeoutException as exc:
            raise ProviderUnavailableError("llm", self.name, "Local request timed out.") from exc
        except httpx.HTTPStatusError as exc:
            raise ProviderUnavailableError(
                "llm", self.name, f"HTTP {exc.response.status_code} from Ollama."
            ) from exc
        except httpx.HTTPError as exc:
            raise ProviderUnavailableError(
                "llm", self.name, f"Local Ollama unavailable: {type(exc).__name__}"
            ) from exc

        latency_ms = round((time.perf_counter() - started) * 1000, 2)
        text = str((data.get("message") or {}).get("content") or "")
        reported = "prompt_eval_count" in data or "eval_count" in data
        prompt_tokens = (
            int(data.get("prompt_eval_count", 0))
            if reported
            else sum(estimate_tokens_from_text(m.content) for m in messages)
        )
        completion_tokens = (
            int(data.get("eval_count", 0)) if reported else estimate_tokens_from_text(text)
        )
        usage = build_usage(
            provider=self.name,
            model=self.model,
            prompt_tokens=prompt_tokens,
            completion_tokens=completion_tokens,
            reported_by_provider=reported,
        )
        return LLMCompletionResult(
            text=text,
            model=str(data.get("model") or self.model),
            provider=self.name,
            prompt_tokens=usage.prompt_tokens,
            completion_tokens=usage.completion_tokens,
            usage=usage,
            finish_reason=str(data.get("done_reason") or "stop"),
            latency_ms=latency_ms,
        )

    async def stream_generate(
        self,
        messages: list[LLMMessage],
        *,
        max_tokens: int = 256,
        temperature: float = 0.2,
    ) -> AsyncIterator[LLMStreamChunk]:
        url = f"{self._base_url}/api/chat"
        payload: dict[str, Any] = {
            "model": self.model,
            "messages": [{"role": m.role, "content": m.content} for m in messages],
            "stream": True,
            "options": {"num_predict": max_tokens, "temperature": temperature},
        }
        accumulated = ""
        last_usage = None
        finish_reason: str | None = None

        try:
            async with self._get_client().stream("POST", url, json=payload) as response:
                response.raise_for_status()
                async for line in response.aiter_lines():
                    if not line.strip():
                        continue
                    data = json.loads(line)
                    delta = str((data.get("message") or {}).get("content") or "")
                    if delta:
                        accumulated += delta
                        yield LLMStreamChunk(
                            delta=delta,
                            done=False,
                            model=self.model,
                            provider=self.name,
                        )
                    if data.get("done"):
                        finish_reason = str(data.get("done_reason") or "stop")
                        reported = "prompt_eval_count" in data or "eval_count" in data
                        last_usage = build_usage(
                            provider=self.name,
                            model=self.model,
                            prompt_tokens=(
                                int(data.get("prompt_eval_count", 0))
                                if reported
                                else sum(estimate_tokens_from_text(m.content) for m in messages)
                            ),
                            completion_tokens=(
                                int(data.get("eval_count", 0))
                                if reported
                                else estimate_tokens_from_text(accumulated)
                            ),
                            reported_by_provider=reported,
                        )
        except httpx.TimeoutException as exc:
            raise ProviderUnavailableError("llm", self.name, "Local stream timed out.") from exc
        except httpx.HTTPStatusError as exc:
            raise ProviderUnavailableError(
                "llm", self.name, f"HTTP {exc.response.status_code} from Ollama stream."
            ) from exc
        except httpx.HTTPError as exc:
            raise ProviderUnavailableError(
                "llm", self.name, f"Local Ollama unavailable: {type(exc).__name__}"
            ) from exc

        if last_usage is None:
            last_usage = build_usage(
                provider=self.name,
                model=self.model,
                prompt_tokens=sum(estimate_tokens_from_text(m.content) for m in messages),
                completion_tokens=estimate_tokens_from_text(accumulated),
                reported_by_provider=False,
            )
        yield LLMStreamChunk(
            delta="",
            done=True,
            model=self.model,
            provider=self.name,
            finish_reason=finish_reason,
            usage=last_usage,
        )
