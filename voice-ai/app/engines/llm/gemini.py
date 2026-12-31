"""Google Gemini REST API adapter (verified v1beta generateContent / SSE stream contract)."""

from __future__ import annotations

import json
import time
from collections.abc import AsyncIterator
from typing import Any

import httpx

from app.core.exceptions import ProviderUnavailableError
from app.engines.llm.base import (
    LLMCompletionResult,
    LLMMessage,
    LLMProviderCapabilities,
    LLMStreamChunk,
)
from app.engines.llm.pricing import build_usage, estimate_tokens_from_text

DEFAULT_GEMINI_BASE_URL = "https://generativelanguage.googleapis.com"


class GeminiLLMProvider:
    """Google Gemini adapter using official v1beta REST API with connection reuse."""

    name = "gemini"

    def __init__(
        self,
        *,
        api_key: str | None,
        model: str = "gemini-2.0-flash",
        base_url: str = DEFAULT_GEMINI_BASE_URL,
        timeout_seconds: float = 20.0,
        client: httpx.AsyncClient | None = None,
    ) -> None:
        self._api_key = api_key.strip() if api_key else None
        self.model = model.strip() or "gemini-2.0-flash"
        self._base_url = base_url.rstrip("/")
        self._timeout = timeout_seconds
        self._external_client = client
        self._client: httpx.AsyncClient | None = client

    @property
    def is_available(self) -> bool:
        return bool(self._api_key)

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
            supports_tool_calling=True,
            supports_structured_output=True,
            supports_usage_reporting=True,
            is_local=False,
            is_paid=True,
            endpoint_host="generativelanguage.googleapis.com",
        )

    async def health_check(self) -> dict[str, object]:
        if not self._api_key:
            return {
                "provider": self.name,
                "available": False,
                "model": self.model,
                "is_local": False,
                "is_paid": True,
                "reason": "GEMINI_API_KEY is not configured.",
            }
        started = time.perf_counter()
        url = f"{self._base_url}/v1beta/models/{self.model}"
        try:
            res = await self._get_client().get(url, headers={"x-goog-api-key": self._api_key})
            latency_ms = round((time.perf_counter() - started) * 1000, 2)
            if res.status_code == 200:
                return {
                    "provider": self.name,
                    "available": True,
                    "model": self.model,
                    "is_local": False,
                    "is_paid": True,
                    "latency_ms": latency_ms,
                }
            return {
                "provider": self.name,
                "available": False,
                "model": self.model,
                "is_local": False,
                "is_paid": True,
                "latency_ms": latency_ms,
                "reason": f"Gemini health check returned HTTP {res.status_code}.",
            }
        except httpx.HTTPError as exc:
            return {
                "provider": self.name,
                "available": False,
                "model": self.model,
                "is_local": False,
                "is_paid": True,
                "reason": f"Gemini connection error: {type(exc).__name__}",
            }

    def _build_payload(
        self,
        messages: list[LLMMessage],
        *,
        max_tokens: int,
        temperature: float,
        response_format_json: bool = False,
    ) -> dict[str, Any]:
        system_parts = [m.content for m in messages if m.role == "system" and m.content.strip()]
        contents: list[dict[str, Any]] = []
        for msg in messages:
            if msg.role == "system":
                continue
            role = "model" if msg.role == "assistant" else "user"
            contents.append({"role": role, "parts": [{"text": msg.content}]})

        generation_config: dict[str, Any] = {
            "maxOutputTokens": max_tokens,
            "temperature": temperature,
        }
        if response_format_json:
            generation_config["responseMimeType"] = "application/json"

        payload: dict[str, Any] = {
            "contents": contents,
            "generationConfig": generation_config,
        }
        if system_parts:
            payload["systemInstruction"] = {"parts": [{"text": "\n\n".join(system_parts)}]}
        return payload

    async def generate(
        self,
        messages: list[LLMMessage],
        *,
        max_tokens: int = 256,
        temperature: float = 0.2,
        response_format_json: bool = False,
    ) -> LLMCompletionResult:
        if not self._api_key:
            raise ProviderUnavailableError("llm", self.name, "GEMINI_API_KEY is not configured.")

        started = time.perf_counter()
        url = f"{self._base_url}/v1beta/models/{self.model}:generateContent"
        payload = self._build_payload(
            messages,
            max_tokens=max_tokens,
            temperature=temperature,
            response_format_json=response_format_json,
        )
        try:
            res = await self._get_client().post(
                url,
                headers={
                    "x-goog-api-key": self._api_key,
                    "Content-Type": "application/json",
                },
                json=payload,
            )
            res.raise_for_status()
            data = res.json()
        except httpx.TimeoutException as exc:
            raise ProviderUnavailableError("llm", self.name, "Request timed out.") from exc
        except httpx.HTTPStatusError as exc:
            raise ProviderUnavailableError(
                "llm", self.name, f"HTTP {exc.response.status_code} from Gemini API."
            ) from exc
        except httpx.HTTPError as exc:
            raise ProviderUnavailableError("llm", self.name, type(exc).__name__) from exc

        latency_ms = round((time.perf_counter() - started) * 1000, 2)
        candidates = data.get("candidates") or []
        text = ""
        finish_reason: str | None = None
        if candidates:
            first = candidates[0]
            finish_reason = first.get("finishReason")
            parts = (first.get("content") or {}).get("parts") or []
            text = "".join(str(p.get("text", "")) for p in parts if isinstance(p, dict))

        meta = data.get("usageMetadata") or {}
        reported = bool(meta)
        prompt_tokens = (
            int(meta.get("promptTokenCount", 0))
            if reported
            else sum(estimate_tokens_from_text(m.content) for m in messages)
        )
        completion_tokens = (
            int(meta.get("candidatesTokenCount", 0))
            if reported
            else estimate_tokens_from_text(text)
        )
        total_tokens = (
            int(meta.get("totalTokenCount", prompt_tokens + completion_tokens))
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
            model=self.model,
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
        if not self._api_key:
            raise ProviderUnavailableError("llm", self.name, "GEMINI_API_KEY is not configured.")

        url = f"{self._base_url}/v1beta/models/{self.model}:streamGenerateContent?alt=sse"
        payload = self._build_payload(messages, max_tokens=max_tokens, temperature=temperature)
        accumulated = ""
        last_usage = None
        finish_reason: str | None = None

        try:
            async with self._get_client().stream(
                "POST",
                url,
                headers={
                    "x-goog-api-key": self._api_key,
                    "Content-Type": "application/json",
                },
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
                    candidates = chunk_data.get("candidates") or []
                    delta = ""
                    if candidates:
                        first = candidates[0]
                        if first.get("finishReason"):
                            finish_reason = str(first["finishReason"])
                        parts = (first.get("content") or {}).get("parts") or []
                        delta = "".join(str(p.get("text", "")) for p in parts if isinstance(p, dict))
                    meta = chunk_data.get("usageMetadata")
                    if isinstance(meta, dict):
                        last_usage = build_usage(
                            provider=self.name,
                            model=self.model,
                            prompt_tokens=int(meta.get("promptTokenCount", 0)),
                            completion_tokens=int(meta.get("candidatesTokenCount", 0)),
                            total_tokens=int(meta.get("totalTokenCount", 0)),
                            reported_by_provider=True,
                        )
                    if delta:
                        accumulated += delta
                        yield LLMStreamChunk(
                            delta=delta,
                            done=False,
                            model=self.model,
                            provider=self.name,
                        )
        except httpx.TimeoutException as exc:
            raise ProviderUnavailableError("llm", self.name, "Stream timed out.") from exc
        except httpx.HTTPStatusError as exc:
            raise ProviderUnavailableError(
                "llm", self.name, f"HTTP {exc.response.status_code} from Gemini stream."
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
