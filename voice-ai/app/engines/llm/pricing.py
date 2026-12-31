"""Token usage tracking and clearly labeled cost estimation utilities."""

from __future__ import annotations

from app.engines.llm.base import LLMUsage

# Indicative USD pricing per 1M tokens (input, output) for cost *estimation* only.
# Actual billing is determined solely by the upstream provider invoice.
INDICATIVE_MODEL_PRICING_PER_1M_USD: dict[str, tuple[float, float]] = {
    "gemini-2.0-flash": (0.10, 0.40),
    "gemini-2.0-flash-lite": (0.075, 0.30),
    "gemini-1.5-flash": (0.075, 0.30),
    "gemini-1.5-pro": (1.25, 5.00),
    "gemini-2.5-flash": (0.15, 0.60),
    "gpt-4o-mini": (0.15, 0.60),
    "gpt-4o": (2.50, 10.00),
    "gpt-4.1-mini": (0.40, 1.60),
    "gpt-4.1-nano": (0.10, 0.40),
}


def estimate_tokens_from_text(text: str) -> int:
    """Conservative heuristic (~3.8 chars/token for mixed English/Hindi/Hinglish)."""
    stripped = text.strip()
    if not stripped:
        return 0
    return max(1, int(round(len(stripped) / 3.8)))


def estimate_cost_usd(
    provider: str,
    model: str,
    prompt_tokens: int,
    completion_tokens: int,
) -> float | None:
    """Return estimated USD cost for a request, or None if pricing is unknown."""
    if provider == "ollama" or provider == "deterministic":
        return 0.0
    normalized = model.strip().lower()
    rates = INDICATIVE_MODEL_PRICING_PER_1M_USD.get(normalized)
    if rates is None:
        # Prefix match for versioned snapshots (e.g. gpt-4o-mini-2024-07-18)
        for prefix, candidate in INDICATIVE_MODEL_PRICING_PER_1M_USD.items():
            if normalized.startswith(prefix):
                rates = candidate
                break
    if rates is None:
        return None
    input_rate, output_rate = rates
    cost = (prompt_tokens / 1_000_000) * input_rate + (completion_tokens / 1_000_000) * output_rate
    return round(cost, 8)


def build_usage(
    *,
    provider: str,
    model: str,
    prompt_tokens: int | None,
    completion_tokens: int | None,
    total_tokens: int | None = None,
    reported_by_provider: bool = False,
) -> LLMUsage:
    p_tok = max(0, prompt_tokens or 0)
    c_tok = max(0, completion_tokens or 0)
    t_tok = max(p_tok + c_tok, total_tokens or 0)
    source = (
        "deterministic"
        if provider == "deterministic"
        else ("provider_reported" if reported_by_provider else "estimated")
    )
    return LLMUsage(
        prompt_tokens=p_tok,
        completion_tokens=c_tok,
        total_tokens=t_tok,
        source=source,
        estimated_cost_usd=estimate_cost_usd(provider, model, p_tok, c_tok),
        cost_is_estimate=True,
        currency="USD",
    )
