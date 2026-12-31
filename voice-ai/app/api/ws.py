"""Authenticated WebSocket endpoint for voice session & real-time STT streaming."""

from __future__ import annotations

import base64
import json
import uuid

from fastapi import APIRouter, WebSocket, WebSocketDisconnect
from pydantic import ValidationError

from app.core.config import Settings
from app.core.exceptions import VoiceAIError
from app.core.logging import get_logger
from app.core.rate_limit import SlidingWindowRateLimiter
from app.core.security import authenticate_websocket
from app.engines.vad.energy import UtteranceSegmenter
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
    segmenter = UtteranceSegmenter(
        speech_threshold=settings.voice_ai_vad_threshold,
        silence_timeout_ms=settings.voice_ai_vad_silence_timeout_ms,
    )
    active_language = "auto"
    active_provider_name: str | None = None
    last_seq = -1
    segments_processed = 0
    total_audio_ms = 0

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

        async def _transcribe_utterance(
            audio_bytes: bytes,
            start_ms: int,
            end_ms: int,
            seq_num: int,
        ) -> None:
            nonlocal segments_processed
            segment_id = f"SEG_{uuid.uuid4().hex[:8].upper()}"
            stt = providers.get_stt(active_provider_name)
            if not stt.is_available:
                await _send_event(
                    websocket,
                    WsServerEvent(
                        type=WsServerEventType.TRANSCRIPTION_ERROR,
                        session_id=session_id,
                        payload={
                            "segment_id": segment_id,
                            "seq": seq_num,
                            "code": "PROVIDER_UNAVAILABLE",
                            "provider": stt.name,
                            "message": f"STT provider '{stt.name}' is unavailable.",
                        },
                    ),
                )
                return
            try:
                result = await stt.transcribe(
                    audio_bytes,
                    sample_rate_hz=16000,
                    language_hint=active_language,
                )
                segments_processed += 1
                await providers.stt_metrics.record_success(result)
                await _send_event(
                    websocket,
                    WsServerEvent(
                        type=WsServerEventType.TRANSCRIPTION_FINAL,
                        session_id=session_id,
                        payload={
                            "segment_id": segment_id,
                            "seq": seq_num,
                            "raw_text": result.raw_text or result.text,
                            "text": result.text,
                            "language": result.language,
                            "start_ms": start_ms,
                            "end_ms": end_ms,
                            "processing_duration_ms": result.processing_duration_ms,
                            "provider": result.provider,
                            "model": result.model,
                            "confidence": result.confidence,
                            "is_final": True,
                            "is_streaming_native": result.is_streaming_native,
                            "financial_verification_required": True,
                        },
                    ),
                )
            except VoiceAIError as stt_exc:
                await providers.stt_metrics.record_failure()
                await _send_event(
                    websocket,
                    WsServerEvent(
                        type=WsServerEventType.TRANSCRIPTION_ERROR,
                        session_id=session_id,
                        payload={
                            "segment_id": segment_id,
                            "seq": seq_num,
                            "code": stt_exc.code,
                            "message": stt_exc.message,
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
            elif event.type == WsClientEventType.AUDIO_START:
                active_language = str(event.payload.get("language", "auto"))
                raw_prov = event.payload.get("provider")
                active_provider_name = str(raw_prov) if raw_prov else None
                silence_ms = event.payload.get("silence_timeout_ms")
                threshold = event.payload.get("vad_threshold")
                segmenter = UtteranceSegmenter(
                    speech_threshold=(
                        float(threshold)
                        if isinstance(threshold, (int, float))
                        else settings.voice_ai_vad_threshold
                    ),
                    silence_timeout_ms=(
                        int(silence_ms)
                        if isinstance(silence_ms, int)
                        else settings.voice_ai_vad_silence_timeout_ms
                    ),
                )
                last_seq = -1
                if session.state == SessionState.CONNECTED:
                    session = await sessions.transition(
                        principal,
                        session_id,
                        SessionState.LISTENING,
                        detail="Audio stream started.",
                    )
                await _send_event(
                    websocket,
                    WsServerEvent(
                        type=WsServerEventType.STATE_CHANGED,
                        session_id=session_id,
                        payload={"state": session.state.value, "language": active_language},
                    ),
                )
            elif event.type == WsClientEventType.AUDIO_CHUNK_V2:
                # Reject duplicate or out-of-order sequence numbers explicitly
                if event.seq is not None:
                    if event.seq <= last_seq:
                        await _send_event(
                            websocket,
                            WsServerEvent(
                                type=WsServerEventType.ERROR,
                                session_id=session_id,
                                payload={
                                    "code": "OUT_OF_ORDER_CHUNK",
                                    "seq": event.seq,
                                    "expected_gt": last_seq,
                                },
                            ),
                        )
                        continue
                    last_seq = event.seq

                b64_chunk = event.payload.get("pcm16_base64")
                if not isinstance(b64_chunk, str) or not b64_chunk:
                    await _send_event(
                        websocket,
                        WsServerEvent(
                            type=WsServerEventType.ERROR,
                            session_id=session_id,
                            payload={
                                "code": "INVALID_AUDIO_CHUNK",
                                "message": "audio.chunk requires non-empty 'pcm16_base64'.",
                            },
                        ),
                    )
                    continue
                try:
                    pcm_bytes = base64.b64decode(b64_chunk, validate=True)
                except Exception:
                    await _send_event(
                        websocket,
                        WsServerEvent(
                            type=WsServerEventType.ERROR,
                            session_id=session_id,
                            payload={
                                "code": "INVALID_BASE64",
                                "message": "Could not decode pcm16_base64 chunk.",
                            },
                        ),
                    )
                    continue

                total_audio_ms += int(round(((len(pcm_bytes) / 2) / 16000.0) * 1000))
                vad_events = segmenter.process_chunk(pcm_bytes)
                for vad_ev in vad_events:
                    if vad_ev.event_type == "speech_started":
                        await _send_event(
                            websocket,
                            WsServerEvent(
                                type=WsServerEventType.SPEECH_STARTED,
                                session_id=session_id,
                                payload={"start_ms": vad_ev.start_ms},
                            ),
                        )
                    elif vad_ev.event_type == "speech_ended" and vad_ev.audio_bytes:
                        await _send_event(
                            websocket,
                            WsServerEvent(
                                type=WsServerEventType.SPEECH_ENDED,
                                session_id=session_id,
                                payload={"start_ms": vad_ev.start_ms, "end_ms": vad_ev.end_ms},
                            ),
                        )
                        await _transcribe_utterance(
                            vad_ev.audio_bytes,
                            vad_ev.start_ms,
                            vad_ev.end_ms,
                            last_seq,
                        )
            elif event.type == WsClientEventType.AUDIO_END:
                for vad_ev in segmenter.flush():
                    if vad_ev.event_type == "speech_ended" and vad_ev.audio_bytes:
                        await _send_event(
                            websocket,
                            WsServerEvent(
                                type=WsServerEventType.SPEECH_ENDED,
                                session_id=session_id,
                                payload={"start_ms": vad_ev.start_ms, "end_ms": vad_ev.end_ms},
                            ),
                        )
                        await _transcribe_utterance(
                            vad_ev.audio_bytes,
                            vad_ev.start_ms,
                            vad_ev.end_ms,
                            last_seq,
                        )
                await _send_event(
                    websocket,
                    WsServerEvent(
                        type=WsServerEventType.SESSION_METRICS,
                        session_id=session_id,
                        payload={
                            "segments_processed": segments_processed,
                            "total_audio_ms": total_audio_ms,
                            "metrics": await providers.stt_metrics.snapshot(),
                        },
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
                                "reason": "No STT provider is available.",
                            },
                        ),
                    )
                else:
                    session = await sessions.transition(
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
                            payload={"state": session.state.value},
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
                            "reason": "Use 'audio.chunk' with pcm16_base64 for Phase 2 STT.",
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
                if segments_processed > 0 or total_audio_ms > 0:
                    await _send_event(
                        websocket,
                        WsServerEvent(
                            type=WsServerEventType.SESSION_COMPLETED,
                            session_id=session_id,
                            payload={
                                "state": updated.state.value,
                                "segments_processed": segments_processed,
                                "total_audio_ms": total_audio_ms,
                            },
                        ),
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
