"""WebSocket event contracts for /api/v1/voice/stream (Phase 1 + Phase 2 + Phase 3)."""

from __future__ import annotations

from datetime import UTC, datetime
from enum import StrEnum
from typing import Any

from pydantic import BaseModel, Field


class WsClientEventType(StrEnum):
    # Phase 1 events
    PING = "ping"
    START = "start"
    AUDIO_CHUNK = "audio_chunk"
    STOP = "stop"
    CANCEL = "cancel"
    # Phase 2 dotted STT streaming events
    AUDIO_START = "audio.start"
    AUDIO_CHUNK_V2 = "audio.chunk"
    AUDIO_END = "audio.end"
    # Phase 3 conversation intelligence events
    TEXT_UTTERANCE = "text_utterance"


class WsServerEventType(StrEnum):
    # Phase 1 events
    CONNECTED = "connected"
    PONG = "pong"
    STATE_CHANGED = "state_changed"
    PROVIDER_UNAVAILABLE = "provider_unavailable"
    ERROR = "error"
    SESSION_ENDED = "session_ended"
    # Phase 2 dotted STT events
    SPEECH_STARTED = "speech.started"
    SPEECH_ENDED = "speech.ended"
    TRANSCRIPTION_PARTIAL = "transcription.partial"
    TRANSCRIPTION_FINAL = "transcription.final"
    TRANSCRIPTION_ERROR = "transcription.error"
    SESSION_METRICS = "session.metrics"
    SESSION_COMPLETED = "session.completed"
    # Phase 4 dotted TTS & playback events
    SYNTHESIS_STARTED = "synthesis.started"
    SYNTHESIS_CHUNK = "synthesis.chunk"
    SYNTHESIS_COMPLETED = "synthesis.completed"
    SYNTHESIS_CANCELLED = "synthesis.cancelled"
    SYNTHESIS_ERROR = "synthesis.error"
    PLAYBACK_STARTED = "playback.started"
    PLAYBACK_COMPLETED = "playback.completed"
    PLAYBACK_INTERRUPTED = "playback.interrupted"
    PLAYBACK_STOPPED = "playback.stopped"
    VOICE_METRICS = "voice.metrics"
    # Phase 3 conversation intelligence events
    CONVERSATION_STARTED = "conversation.started"
    INTENT_DETECTED = "intent.detected"
    ENTITY_EXTRACTED = "entity.extracted"
    RESPONSE_STARTED = "response.started"
    RESPONSE_DELTA = "response.delta"
    RESPONSE_VALIDATED = "response.validated"
    RESPONSE_COMPLETED = "response.completed"
    TOOL_REQUESTED = "tool.requested"
    TOOL_COMPLETED = "tool.completed"
    TOOL_REJECTED = "tool.rejected"
    CONVERSATION_ESCALATED = "conversation.escalated"
    CONVERSATION_COMPLETED = "conversation.completed"
    CONVERSATION_ERROR = "conversation.error"
    USAGE_UPDATED = "usage.updated"


class WsClientEvent(BaseModel):
    type: WsClientEventType
    payload: dict[str, Any] = Field(default_factory=dict)
    seq: int | None = Field(default=None, ge=0)
    client_ts: datetime | None = None


class WsServerEvent(BaseModel):
    type: WsServerEventType
    session_id: str
    payload: dict[str, Any] = Field(default_factory=dict)
    server_ts: datetime = Field(default_factory=lambda: datetime.now(UTC))
