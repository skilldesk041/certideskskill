"""LLM engine contracts and configurable provider adapters."""

from app.engines.llm.base import (
    LLMCompletionResult,
    LLMGenerationConfig,
    LLMMessage,
    LLMProvider,
    LLMProviderCapabilities,
    LLMProviderHealth,
    LLMStreamChunk,
    LLMToolCall,
    LLMToolDefinition,
    LLMUsage,
)
from app.engines.llm.pricing import build_usage, estimate_cost_usd, estimate_tokens_from_text
from app.engines.llm.registry import SUPPORTED_LLM_PROVIDERS, LLMProviderRegistry

__all__ = [
    "LLMCompletionResult",
    "LLMGenerationConfig",
    "LLMMessage",
    "LLMProvider",
    "LLMProviderCapabilities",
    "LLMProviderHealth",
    "LLMProviderRegistry",
    "LLMStreamChunk",
    "LLMToolCall",
    "LLMToolDefinition",
    "LLMUsage",
    "SUPPORTED_LLM_PROVIDERS",
    "build_usage",
    "estimate_cost_usd",
    "estimate_tokens_from_text",
]
