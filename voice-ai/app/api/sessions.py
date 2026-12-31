"""Session lifecycle REST endpoints with authentication, rate limiting, and tenant isolation."""

from __future__ import annotations

from fastapi import APIRouter, Depends, Request, status

from app.api.deps import get_rate_limiter, get_session_manager
from app.core.rate_limit import SlidingWindowRateLimiter
from app.core.security import get_current_principal
from app.models.auth import AuthenticatedPrincipal
from app.models.session import CreateSessionRequest
from app.services.session_manager import SessionManager

router = APIRouter(prefix="/api/v1/sessions", tags=["sessions"])


def _rate_limit_key(principal: AuthenticatedPrincipal, request: Request) -> str:
    client_host = request.client.host if request.client else "unknown"
    return f"sessions:{principal.uid}:{client_host}"


@router.post("", status_code=status.HTTP_201_CREATED)
async def create_session(
    payload: CreateSessionRequest,
    request: Request,
    principal: AuthenticatedPrincipal = Depends(get_current_principal),
    sessions: SessionManager = Depends(get_session_manager),
    rate_limiter: SlidingWindowRateLimiter = Depends(get_rate_limiter),
) -> dict[str, object]:
    await rate_limiter.check(_rate_limit_key(principal, request))
    session = await sessions.create_session(principal, payload)
    return {
        "ok": True,
        "data": session.model_dump(mode="json"),
    }


@router.get("/{session_id}")
async def get_session(
    session_id: str,
    request: Request,
    principal: AuthenticatedPrincipal = Depends(get_current_principal),
    sessions: SessionManager = Depends(get_session_manager),
    rate_limiter: SlidingWindowRateLimiter = Depends(get_rate_limiter),
) -> dict[str, object]:
    await rate_limiter.check(_rate_limit_key(principal, request))
    session = await sessions.get_session(principal, session_id)
    return {
        "ok": True,
        "data": session.model_dump(mode="json"),
    }


@router.delete("/{session_id}")
async def delete_session(
    session_id: str,
    request: Request,
    principal: AuthenticatedPrincipal = Depends(get_current_principal),
    sessions: SessionManager = Depends(get_session_manager),
    rate_limiter: SlidingWindowRateLimiter = Depends(get_rate_limiter),
) -> dict[str, object]:
    await rate_limiter.check(_rate_limit_key(principal, request))
    session = await sessions.cancel_session(
        principal,
        session_id,
        reason="Cancelled via DELETE /api/v1/sessions/{sessionId}.",
    )
    return {
        "ok": True,
        "data": session.model_dump(mode="json"),
    }
