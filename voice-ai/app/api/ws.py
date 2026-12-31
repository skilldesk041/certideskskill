"""Authenticated WebSocket endpoint for voice session lifecycle streaming."""

from __future__ import annotations

import json

from fastapi import APIRouter, WebSocket, WebSocketDisconnect
from pydantic import ValidationError

from app.core.config import Settings
from app.core.exceptions import VoiceAIError
from app.core.logging import get_logger
from app.core.rate_limit import SlidingWindowRateLimiter
from app.core.security import authenticate_websocket
from app.models.session import TERMINAL_STATES, SessionState
from app.models.ws import (
    WsClientEvent,
    WsClientEventType,
    WsServerEvent,
    WsServerEventType,
)
from app.providers.registry import ProviderRegistry
from app.services.session_manager import SessionManager

logger = get_logger("voice_ai.ws")
router = APIRouter(prefix="/api/v1/voice", tags=["websocket"])


async def _send_event(websocket: WebSocket, event: WsServerEvent) -> None:
    await websocket.send_text(event.model_dump_json())


@router.websocket("/stream")
async def voice_stream(websocket: WebSocket) -> None:
    settings: Settings = websocket.app.state.settings
    sessions: SessionManager = websocket.app.state.sessions
    providers: ProviderRegistry = websocket.app.state.providers
    rate_limiter: SlidingWindowRateLimiter = websocket.app.state.rate_limiter

    session_id = websocket.query_params.get("session_id", "").strip()
    if not session_id:
        await websocket.close(code=4400, reason="session_id query parameter is required")
        return

    try:
        principal = await authenticate_websocket(websocket, settings)
        client_host = websocket.client.host if websocket.client else "unknown"
        await rate_limiter.check(f"ws:{principal.uid}:{client_host}")
        session = await sessions.get_session(principal, session_id)
    except VoiceAIError as exc:
        close_code = 4401 if exc.status_code == 401 else 4403 if exc.status_code == 403 else 4404
        if exc.status_code == 429:
            close_code = 4429
        await websocket.close(code=close_code, reason=exc.code)
        return

    if session.state in TERMINAL_STATES:
        await websocket.close(code=4409, reason="SESSION_ALREADY_ENDED")
        return

    await websocket.accept()
    connected_by_us = False

    try:
        if session.state == SessionState.CREATED:
            session = await sessions.transition(
                principal,
                session_id,
                SessionState.CONNECTING,
                detail="WebSocket stream handshake initiated.",
            )
        if session.state == SessionState.CONNECTING:
            session = await sessions.transition(
                principal,
                session_id,
                SessionState.CONNECTED,
                detail="WebSocket stream connected.",
            )
            connected_by_us = True

        await _send_event(
            websocket,
            WsServerEvent(
                type=WsServerEventType.CONNECTED,
                session_id=session_id,
                payload={
                    "state": session.state.value,
                    "institute_id": session.institute_id,
                    "outbound_calling_enabled": settings.voice_ai_outbound_calling_enabled,
                },
            ),
        )

        while True:
            raw_message = await websocket.receive_text()
            if len(raw_message.encode("utf-8")) > settings.voice_ai_ws_max_message_bytes:
                await _send_event(
                    websocket,
                    WsServerEvent(
                        type=WsServerEventType.ERROR,
                        session_id=session_id,
                        payload={
                            "code": "MESSAGE_TOO_LARGE",
                            "message": "WebSocket payload exceeds configured limit.",
                        },
                    ),
                )
                continue

            try:
                data = json.loads(raw_message)
                event = WsClientEvent.model_validate(data)
            except (json.JSONDecodeError, ValidationError):
                await _send_event(
                    websocket,
                    WsServerEvent(
                        type=WsServerEventType.ERROR,
                        session_id=session_id,
                        payload={
                            "code": "INVALID_EVENT",
                            "message": "Expected a valid WsClientEvent JSON payload.",
                        },
                    ),
                )
                continue

            if event.type == WsClientEventType.PING:
                await _send_event(
                    websocket,
                    WsServerEvent(
                        type=WsServerEventType.PONG,
                        session_id=session_id,
                        payload={"echo": event.payload},
                    ),
                )
            elif event.type == WsClientEventType.START:
                stt = providers.get_stt()
                if not stt.is_available:
                    await _send_event(
                        websocket,
                        WsServerEvent(
                            type=WsServerEventType.PROVIDER_UNAVAILABLE,
                            session_id=session_id,
                            payload={
                                "provider_type": "stt",
                                "provider": stt.name,
                                "reason": "No STT provider is configured in Phase 1.",
                            },
                        ),
                    )
                else:
                    updated = await sessions.transition(
                        principal,
                        session_id,
                        SessionState.LISTENING,
                        detail="Audio capture started.",
                    )
                    await _send_event(
                        websocket,
                        WsServerEvent(
                            type=WsServerEventType.STATE_CHANGED,
                            session_id=session_id,
                            payload={"state": updated.state.value},
                        ),
                    )
            elif event.type == WsClientEventType.AUDIO_CHUNK:
                stt = providers.get_stt()
                await _send_event(
                    websocket,
                    WsServerEvent(
                        type=WsServerEventType.PROVIDER_UNAVAILABLE,
                        session_id=session_id,
                        payload={
                            "provider_type": "stt",
                            "provider": stt.name,
                            "reason": "Audio transcription providers are not enabled in Phase 1.",
                        },
                    ),
                )
            elif event.type == WsClientEventType.STOP:
                updated = await sessions.transition(
                    principal,
                    session_id,
                    SessionState.COMPLETED,
                    detail="Session stopped cleanly via WebSocket.",
                )
                await _send_event(
                    websocket,
                    WsServerEvent(
                        type=WsServerEventType.SESSION_ENDED,
                        session_id=session_id,
                        payload={"state": updated.state.value},
                    ),
                )
                await websocket.close(code=1000, reason="COMPLETED")
                return
            elif event.type == WsClientEventType.CANCEL:
                updated = await sessions.cancel_session(
                    principal,
                    session_id,
                    reason="Cancelled via WebSocket.",
                )
                await _send_event(
                    websocket,
                    WsServerEvent(
                        type=WsServerEventType.SESSION_ENDED,
                        session_id=session_id,
                        payload={"state": updated.state.value},
                    ),
                )
                await websocket.close(code=1000, reason="CANCELLED")
                return

    except WebSocketDisconnect:
        logger.info("WebSocket disconnected for session %s", session_id)
    except VoiceAIError as exc:
        logger.warning("WebSocket domain error for session %s: %s", session_id, exc.code)
        try:
            await _send_event(
                websocket,
                WsServerEvent(
                    type=WsServerEventType.ERROR,
                    session_id=session_id,
                    payload={"code": exc.code, "message": exc.message},
                ),
            )
            await websocket.close(code=1011, reason=exc.code)
        except Exception as close_exc:
            logger.debug("WebSocket error close failed: %s", type(close_exc).__name__)
    finally:
        if connected_by_us:
            try:
                current = await sessions.get_session(principal, session_id)
                if current.state not in TERMINAL_STATES:
                    await sessions.cancel_session(
                        principal,
                        session_id,
                        reason="WebSocket disconnected before session completion.",
                    )
            except Exception as cleanup_exc:
                logger.warning("WebSocket cleanup error: %s", type(cleanup_exc).__name__)
