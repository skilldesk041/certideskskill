"""Authenticated conversation orchestration REST and SSE streaming endpoints."""

from __future__ import annotations

import asyncio
import json
from collections.abc import AsyncIterator
from typing import Any

from fastapi import APIRouter, Depends, Request, status
from fastapi.responses import StreamingResponse

from app.api.deps import get_conversation_orchestrator, get_rate_limiter
from app.core.rate_limit import SlidingWindowRateLimiter
from app.core.security import get_current_principal
from app.models.auth import AuthenticatedPrincipal
from app.models.conversation import CreateConversationRequest, SendMessageRequest
from app.services.conversation.orchestrator import ConversationOrchestrator

router = APIRouter(prefix="/api/v1/conversations", tags=["conversations"])


def _rate_key(principal: AuthenticatedPrincipal, request: Request) -> str:
    host = request.client.host if request.client else "unknown"
    return f"conv:{principal.uid}:{host}"


@router.post("", status_code=status.HTTP_201_CREATED)
async def create_conversation(
    payload: CreateConversationRequest,
    request: Request,
    principal: AuthenticatedPrincipal = Depends(get_current_principal),
    orchestrator: ConversationOrchestrator = Depends(get_conversation_orchestrator),
    rate_limiter: SlidingWindowRateLimiter = Depends(get_rate_limiter),
) -> dict[str, object]:
    await rate_limiter.check(_rate_key(principal, request))
    memory = await orchestrator.create_conversation(principal, payload)
    return {
        "ok": True,
        "data": memory.public_snapshot(),
    }


@router.get("/{conversation_id}")
async def get_conversation(
    conversation_id: str,
    request: Request,
    principal: AuthenticatedPrincipal = Depends(get_current_principal),
    orchestrator: ConversationOrchestrator = Depends(get_conversation_orchestrator),
    rate_limiter: SlidingWindowRateLimiter = Depends(get_rate_limiter),
) -> dict[str, object]:
    await rate_limiter.check(_rate_key(principal, request))
    memory = orchestrator.get_conversation(principal, conversation_id)
    return {
        "ok": True,
        "data": memory.public_snapshot(),
    }


@router.post("/{conversation_id}/messages", response_model=None)
async def send_conversation_message(
    conversation_id: str,
    payload: SendMessageRequest,
    request: Request,
    principal: AuthenticatedPrincipal = Depends(get_current_principal),
    orchestrator: ConversationOrchestrator = Depends(get_conversation_orchestrator),
    rate_limiter: SlidingWindowRateLimiter = Depends(get_rate_limiter),
) -> dict[str, object] | StreamingResponse:
    await rate_limiter.check(_rate_key(principal, request))
    if not payload.stream:
        result = await orchestrator.process_message(principal, conversation_id, payload)
        return {
            "ok": True,
            "data": result.model_dump(mode="json"),
        }

    queue: asyncio.Queue[tuple[str, dict[str, Any]] | None] = asyncio.Queue()

    async def _on_event(event_type: str, event_payload: dict[str, Any]) -> None:
        await queue.put((event_type, event_payload))

    async def _runner() -> None:
        try:
            result = await orchestrator.process_message(
                principal, conversation_id, payload, on_event=_on_event
            )
            await queue.put(("message.result", result.model_dump(mode="json")))
        except Exception as exc:
            await queue.put(
                (
                    "conversation.error",
                    {"code": getattr(exc, "code", "INTERNAL_ERROR"), "message": str(exc)},
                )
            )
        finally:
            await queue.put(None)

    async def _sse_stream() -> AsyncIterator[str]:
        task = asyncio.create_task(_runner())
        try:
            while True:
                item = await queue.get()
                if item is None:
                    break
                event_name, data = item
                yield f"event: {event_name}\ndata: {json.dumps(data, ensure_ascii=False)}\n\n"
        finally:
            if not task.done():
                task.cancel()

    return StreamingResponse(_sse_stream(), media_type="text/event-stream")


@router.post("/{conversation_id}/cancel")
async def cancel_conversation(
    conversation_id: str,
    request: Request,
    principal: AuthenticatedPrincipal = Depends(get_current_principal),
    orchestrator: ConversationOrchestrator = Depends(get_conversation_orchestrator),
    rate_limiter: SlidingWindowRateLimiter = Depends(get_rate_limiter),
) -> dict[str, object]:
    await rate_limiter.check(_rate_key(principal, request))
    result = await orchestrator.cancel_active_response(principal, conversation_id)
    return {
        "ok": True,
        "data": result,
    }


@router.get("/{conversation_id}/summary")
async def get_conversation_summary(
    conversation_id: str,
    request: Request,
    principal: AuthenticatedPrincipal = Depends(get_current_principal),
    orchestrator: ConversationOrchestrator = Depends(get_conversation_orchestrator),
    rate_limiter: SlidingWindowRateLimiter = Depends(get_rate_limiter),
) -> dict[str, object]:
    await rate_limiter.check(_rate_key(principal, request))
    summary = orchestrator.generate_summary(principal, conversation_id)
    return {
        "ok": True,
        "data": summary.model_dump(mode="json"),
    }
