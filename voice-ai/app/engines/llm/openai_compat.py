"""OpenAI and OpenAI-compatible Chat Completions REST API adapter."""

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

DEFAULT_OPENAI_BASE_URL = "https://api.openai.com/v1"


class OpenAICompatibleLLMProvider:
    """Adapter for OpenAI and verified OpenAI-compatible /chat/completions endpoints."""

    def __init__(
        self,
        *,
        provider_name: str = "openai",
        api_key: str | None,
        model: str = "gpt-4o-mini",
        base_url: str = DEFAULT_OPENAI_BASE_URL,
        timeout_seconds: float = 20.0,
        is_paid: bool = True,
        client: httpx.AsyncClient | None = None,
    ) -> None:
        self.name = provider_name
        self._api_key = api_key.strip() if api_key else None
        self.model = model.strip() or "gpt-4o-mini"
        self._base_url = base_url.rstrip("/")
        self._timeout = timeout_seconds
        self._is_paid = is_paid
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
        if self.name == "openai":
            return bool(self._api_key)
        return bool(self._base_url and self._api_key)

    def _get_client(self) -> httpx.AsyncClient:
        if self._client is None:
            self._client = httpx.AsyncClient(timeout=httpx.Timeout(self._timeout))
        return self._client

    async def aclose(self) -> None:
        if self._client is not None and self._external_client is None:
            await self._client.aclose()
            self._client = None

    def _headers(self) -> dict[str, str]:
        headers = {"Content-Type": "application/json"}
        if self._api_key:
            headers["Authorization"] = f"Bearer {self._api_key}"
        return headers

    def capabilities(self) -> LLMProviderCapabilities:
        return LLMProviderCapabilities(
            provider=self.name,
            model=self.model,
            supports_streaming=True,
            supports_tool_calling=True,
            supports_structured_output=True,
            supports_usage_reporting=True,
            is_local=False,
            is_paid=self._is_paid,
            endpoint_host=self._endpoint_host,
        )

    async def health_check(self) -> dict[str, object]:
        if not self.is_available:
            env_hint = "OPENAI_API_KEY" if self.name == "openai" else "OPENAI_COMPAT_API_KEY"
            return {
                "provider": self.name,
                "available": False,
                "model": self.model,
                "is_local": False,
                "is_paid": self._is_paid,
                "endpoint_host": self._endpoint_host,
                "reason": f"{env_hint} is not configured.",
            }
        started = time.perf_counter()
        url = f"{self._base_url}/models"
        try:
            res = await self._get_client().get(url, headers=self._headers())
            latency_ms = round((time.perf_counter() - started) * 1000, 2)
            if res.status_code == 200:
                return {
                    "provider": self.name,
                    "available": True,
                    "model": self.model,
                    "is_local": False,
                    "is_paid": self._is_paid,
                    "endpoint_host": self._endpoint_host,
                    "latency_ms": latency_ms,
                }
            return {
                "provider": self.name,
                "available": False,
                "model": self.model,
                "is_local": False,
                "is_paid": self._is_paid,
                "endpoint_host": self._endpoint_host,
                "latency_ms": latency_ms,
                "reason": f"Health check returned HTTP {res.status_code}.",
            }
        except httpx.HTTPError as exc:
            return {
                "provider": self.name,
                "available": False,
                "model": self.model,
                "is_local": False,
                "is_paid": self._is_paid,
                "endpoint_host": self._endpoint_host,
                "reason": f"Connection error: {type(exc).__name__}",
            }

    async def generate(
        self,
        messages: list[LLMMessage],
        *,
        max_tokens: int = 256,
        temperature: float = 0.2,
        response_format_json: bool = False,
    ) -> LLMCompletionResult:
        if not self.is_available:
            raise ProviderUnavailableError(
                "llm", self.name, f"{self.name} credentials are not configured."
            )

        started = time.perf_counter()
        url = f"{self._base_url}/chat/completions"
        payload: dict[str, Any] = {
            "model": self.model,
            "messages": [{"role": m.role, "content": m.content} for m in messages],
            "max_tokens": max_tokens,
            "temperature": temperature,
            "stream": False,
        }
        if response_format_json:
            payload["response_format"] = {"type": "json_object"}

        try:
            res = await self._get_client().post(url, headers=self._headers(), json=payload)
            res.raise_for_status()
            data = res.json()
        except httpx.TimeoutException as exc:
            raise ProviderUnavailableError("llm", self.name, "Request timed out.") from exc
        except httpx.HTTPStatusError as exc:
            raise ProviderUnavailableError(
                "llm", self.name, f"HTTP {exc.response.status_code} from {self.name} API."
            ) from exc
        except httpx.HTTPError as exc:
            raise ProviderUnavailableError("llm", self.name, type(exc).__name__) from exc

        latency_ms = round((time.perf_counter() - started) * 1000, 2)
        choices = data.get("choices") or []
        text = ""
        finish_reason: str | None = None
        if choices:
            first = choices[0]
            finish_reason = first.get("finish_reason")
            text = str((first.get("message") or {}).get("content") or "")

        raw_usage = data.get("usage") or {}
        reported = bool(raw_usage)
        prompt_tokens = (
            int(raw_usage.get("prompt_tokens", 0))
            if reported
            else sum(estimate_tokens_from_text(m.content) for m in messages)
        )
        completion_tokens = (
            int(raw_usage.get("completion_tokens", 0))
            if reported
            else estimate_tokens_from_text(text)
        )
        total_tokens = (
            int(raw_usage.get("total_tokens", prompt_tokens + completion_tokens))
            if reported
            else prompt_tokens + completion_tokens
        )
        usage = build_usage(
            provider=self.name,
            model=self.model,
            prompt_tokens=prompt_tokens,
            completion_tokens=completion_tokens,
            total_tokens=total_tokens,
            reported_by_provider=reported,
        )
        return LLMCompletionResult(
            text=text,
            model=str(data.get("model") or self.model),
            provider=self.name,
            prompt_tokens=usage.prompt_tokens,
            completion_tokens=usage.completion_tokens,
            usage=usage,
            finish_reason=finish_reason,
            latency_ms=latency_ms,
        )

    async def stream_generate(
        self,
        messages: list[LLMMessage],
        *,
        max_tokens: int = 256,
        temperature: float = 0.2,
    ) -> AsyncIterator[LLMStreamChunk]:
        if not self.is_available:
            raise ProviderUnavailableError(
                "llm", self.name, f"{self.name} credentials are not configured."
            )

        url = f"{self._base_url}/chat/completions"
        payload: dict[str, Any] = {
            "model": self.model,
            "messages": [{"role": m.role, "content": m.content} for m in messages],
            "max_tokens": max_tokens,
            "temperature": temperature,
            "stream": True,
            "stream_options": {"include_usage": True},
        }
        accumulated = ""
        last_usage = None
        finish_reason: str | None = None

        try:
            async with self._get_client().stream(
                "POST",
                url,
                headers=self._headers(),
                json=payload,
            ) as response:
                response.raise_for_status()
                async for line in response.aiter_lines():
                    if not line.startswith("data:"):
                        continue
                    raw = line[5:].strip()
                    if not raw or raw == "[DONE]":
                        continue
                    chunk_data = json.loads(raw)
                    choices = chunk_data.get("choices") or []
                    if choices:
                        first = choices[0]
                        if first.get("finish_reason"):
                            finish_reason = str(first["finish_reason"])
                        delta = str((first.get("delta") or {}).get("content") or "")
                        if delta:
                            accumulated += delta
                            yield LLMStreamChunk(
                                delta=delta,
                                done=False,
                                model=self.model,
                                provider=self.name,
                            )
                    raw_usage = chunk_data.get("usage")
                    if isinstance(raw_usage, dict):
                        last_usage = build_usage(
                            provider=self.name,
                            model=self.model,
                            prompt_tokens=int(raw_usage.get("prompt_tokens", 0)),
                            completion_tokens=int(raw_usage.get("completion_tokens", 0)),
                            total_tokens=int(raw_usage.get("total_tokens", 0)),
                            reported_by_provider=True,
                        )
        except httpx.TimeoutException as exc:
            raise ProviderUnavailableError("llm", self.name, "Stream timed out.") from exc
        except httpx.HTTPStatusError as exc:
            raise ProviderUnavailableError(
                "llm", self.name, f"HTTP {exc.response.status_code} from {self.name} stream."
            ) from exc
        except httpx.HTTPError as exc:
            raise ProviderUnavailableError("llm", self.name, type(exc).__name__) from exc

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
