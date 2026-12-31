"""AI Language Model (LLM) provider protocol, pricing, and typed contracts."""

from __future__ import annotations

from typing import Any, Literal, Protocol, runtime_checkable

from pydantic import BaseModel, Field

UsageSource = Literal["provider_reported", "estimated", "deterministic", "unavailable"]


class LLMMessage(BaseModel):
    role: Literal["system", "user", "assistant"]
    content: str


class LLMUsage(BaseModel):
    prompt_tokens: int = Field(default=0, ge=0)
    completion_tokens: int = Field(default=0, ge=0)
    total_tokens: int = Field(default=0, ge=0)
    source: UsageSource = "unavailable"
    estimated_cost_usd: float | None = Field(default=None, ge=0.0)
    cost_is_estimate: bool = True
    currency: str = "USD"


class LLMToolDefinition(BaseModel):
    name: str
    description: str
    parameters_schema: dict[str, Any] = Field(default_factory=dict)


class LLMToolCall(BaseModel):
    call_id: str
    name: str
    arguments: dict[str, Any] = Field(default_factory=dict)


class LLMProviderCapabilities(BaseModel):
    provider: str
    model: str | None = None
    supports_streaming: bool = False
    supports_tool_calling: bool = False
    supports_structured_output: bool = False
    supports_usage_reporting: bool = False
    is_local: bool = False
    is_paid: bool = False
    max_context_tokens: int | None = None
    endpoint_host: str | None = None


class LLMProviderHealth(BaseModel):
    provider: str
    available: bool
    model: str | None = None
    is_local: bool = False
    is_paid: bool = False
    latency_ms: float | None = None
    reason: str | None = None
    endpoint_host: str | None = None
    checked_models: list[str] = Field(default_factory=list)


class LLMCompletionResult(BaseModel):
    text: str
    model: str
    provider: str
    prompt_tokens: int = 0
    completion_tokens: int = 0
    usage: LLMUsage = Field(default_factory=LLMUsage)
    tool_calls: list[LLMToolCall] = Field(default_factory=list)
    finish_reason: str | None = None
    latency_ms: float | None = None
    metadata: dict[str, object] = Field(default_factory=dict)


class LLMStreamChunk(BaseModel):
    delta: str = ""
    done: bool = False
    model: str = ""
    provider: str = ""
    finish_reason: str | None = None
    usage: LLMUsage | None = None
    tool_calls: list[LLMToolCall] = Field(default_factory=list)


class LLMGenerationConfig(BaseModel):
    model: str | None = None
    max_tokens: int = Field(default=256, ge=1, le=4096)
    temperature: float = Field(default=0.2, ge=0.0, le=2.0)
    timeout_seconds: float = Field(default=20.0, gt=0.1, le=120.0)
    response_format_json: bool = False
    tools: list[LLMToolDefinition] = Field(default_factory=list)


@runtime_checkable
class LLMProvider(Protocol):
    name: str

    @property
    def is_available(self) -> bool: ...

    async def health_check(self) -> dict[str, object]: ...

    async def generate(
        self,
        messages: list[LLMMessage],
        *,
        max_tokens: int = 256,
        temperature: float = 0.2,
    ) -> LLMCompletionResult: ...
