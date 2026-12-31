"""WebSocket event contracts for /api/v1/voice/stream."""

from __future__ import annotations

from datetime import UTC, datetime
from enum import StrEnum
from typing import Any

from pydantic import BaseModel, Field


class WsClientEventType(StrEnum):
    PING = "ping"
    START = "start"
    AUDIO_CHUNK = "audio_chunk"
    STOP = "stop"
    CANCEL = "cancel"


class WsServerEventType(StrEnum):
    CONNECTED = "connected"
    PONG = "pong"
    STATE_CHANGED = "state_changed"
    PROVIDER_UNAVAILABLE = "provider_unavailable"
    ERROR = "error"
    SESSION_ENDED = "session_ended"


class WsClientEvent(BaseModel):
    type: WsClientEventType
    payload: dict[str, Any] = Field(default_factory=dict)
    client_ts: datetime | None = None


class WsServerEvent(BaseModel):
    type: WsServerEventType
    session_id: str
    payload: dict[str, Any] = Field(default_factory=dict)
    server_ts: datetime = Field(default_factory=lambda: datetime.now(UTC))
