"""Local benchmark comparing deterministic fast-path vs LLM test double performance."""

from __future__ import annotations

import asyncio
import statistics
import sys
import time
import tracemalloc
from collections.abc import AsyncIterator
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from app.core.config import Settings
from app.engines.llm.base import LLMCompletionResult, LLMMessage, LLMProviderCapabilities, LLMStreamChunk
from app.engines.llm.pricing import build_usage
from app.main import create_app
from app.models.auth import AuthenticatedPrincipal, UserRole
from app.models.conversation import CreateConversationRequest, SendMessageRequest
from app.services.conversation.orchestrator import ConversationOrchestrator


class BenchLLM:
    name = "bench_double"
    model = "gemini-2.0-flash"
    is_available = True

    def capabilities(self) -> LLMProviderCapabilities:
        return LLMProviderCapabilities(
            provider=self.name, model=self.model, supports_streaming=True, is_paid=True
        )

    async def health_check(self) -> dict[str, object]:
        return {"provider": self.name, "available": True}

    async def generate(
        self, messages: list[LLMMessage], *, max_tokens: int = 256, temperature: float = 0.2
    ) -> LLMCompletionResult:
        usage = build_usage(
            provider="gemini", model=self.model, prompt_tokens=180, completion_tokens=28, reported_by_provider=True
        )
        return LLMCompletionResult(
            text="Your simulated fee is ₹12,500 due on 2027-01-15.",
            model=self.model,
            provider=self.name,
            usage=usage,
        )

    async def stream_generate(
        self, messages: list[LLMMessage], *, max_tokens: int = 256, temperature: float = 0.2
    ) -> AsyncIterator[LLMStreamChunk]:
        for word in ["Your ", "simulated ", "fee ", "is ", "₹12,500."]:
            await asyncio.sleep(0.005)
            yield LLMStreamChunk(delta=word, done=False, model=self.model, provider=self.name)
        usage = build_usage(
            provider="gemini", model=self.model, prompt_tokens=180, completion_tokens=28, reported_by_provider=True
        )
        yield LLMStreamChunk(delta="", done=True, model=self.model, provider=self.name, usage=usage)


async def main() -> None:
    settings = Settings(voice_ai_env="test", voice_ai_llm_provider="none")
    app = create_app(settings)
    app.state.providers.llm_registry.register("bench_double", BenchLLM())
    orch: ConversationOrchestrator = app.state.orchestrator
    principal = AuthenticatedPrincipal(uid="bench", role=UserRole.INSTITUTE_ADMIN, institute_id="inst_alpha")

    tracemalloc.start()
    det_latencies: list[float] = []
    llm_latencies: list[float] = []
    llm_ttfts: list[float] = []
    total_tokens = 0
    total_cost = 0.0

    for i in range(20):
        conv = await orch.create_conversation(principal, CreateConversationRequest())
        r_det = await orch.process_message(principal, conv.session_id, SendMessageRequest(text="Hello"))
        det_latencies.append(r_det.latency_ms)

        r_ver = await orch.process_message(
            principal,
            conv.session_id,
            SendMessageRequest(text="Yes speaking, how much fee is pending?", provider="bench_double"),
        )
        llm_latencies.append(r_ver.latency_ms)
        if r_ver.ttft_ms is not None:
            llm_ttfts.append(r_ver.ttft_ms)
        total_tokens += r_ver.usage.total_tokens
        total_cost += r_ver.usage.estimated_cost_usd or 0.0

    # Concurrent 10 sessions test
    t0 = time.perf_counter()
    convs = [await orch.create_conversation(principal, CreateConversationRequest()) for _ in range(10)]
    await asyncio.gather(
        *(orch.process_message(principal, c.session_id, SendMessageRequest(text="Namaste")) for c in convs)
    )
    concurrent_ms = round((time.perf_counter() - t0) * 1000, 2)
    _, peak_mem = tracemalloc.get_traced_memory()
    tracemalloc.stop()

    print(f"Deterministic avg latency: {statistics.mean(det_latencies):.2f} ms (p95={sorted(det_latencies)[18]:.2f} ms)")
    print(f"LLM-double avg latency:    {statistics.mean(llm_latencies):.2f} ms | avg TTFT: {statistics.mean(llm_ttfts):.2f} ms")
    print(f"Avg tokens / LLM turn:     {total_tokens / 20:.1f} | Avg est. cost / turn: ${total_cost / 20:.6f}")
    print(f"10 concurrent sessions:    {concurrent_ms:.2f} ms total")
    print(f"Peak traced memory:        {peak_mem / 1024:.1f} KB")


if __name__ == "__main__":
    asyncio.run(main())
