"""Voice session state machine models and transition rules."""

from __future__ import annotations

from datetime import UTC, datetime
from enum import StrEnum
from typing import Any

from pydantic import BaseModel, Field


class SessionState(StrEnum):
    CREATED = "CREATED"
    CONNECTING = "CONNECTING"
    CONNECTED = "CONNECTED"
    LISTENING = "LISTENING"
    PROCESSING = "PROCESSING"
    SPEAKING = "SPEAKING"
    COMPLETED = "COMPLETED"
    FAILED = "FAILED"
    CANCELLED = "CANCELLED"


TERMINAL_STATES: frozenset[SessionState] = frozenset(
    {SessionState.COMPLETED, SessionState.FAILED, SessionState.CANCELLED}
)

ACTIVE_STATES: frozenset[SessionState] = frozenset(
    {
        SessionState.CREATED,
        SessionState.CONNECTING,
        SessionState.CONNECTED,
        SessionState.LISTENING,
        SessionState.PROCESSING,
        SessionState.SPEAKING,
    }
)

ALLOWED_TRANSITIONS: dict[SessionState, frozenset[SessionState]] = {
    SessionState.CREATED: frozenset(
        {SessionState.CONNECTING, SessionState.CANCELLED, SessionState.FAILED}
    ),
    SessionState.CONNECTING: frozenset(
        {SessionState.CONNECTED, SessionState.CANCELLED, SessionState.FAILED}
    ),
    SessionState.CONNECTED: frozenset(
        {
            SessionState.LISTENING,
            SessionState.PROCESSING,
            SessionState.SPEAKING,
            SessionState.COMPLETED,
            SessionState.CANCELLED,
            SessionState.FAILED,
        }
    ),
    SessionState.LISTENING: frozenset(
        {
            SessionState.PROCESSING,
            SessionState.SPEAKING,
            SessionState.COMPLETED,
            SessionState.CANCELLED,
            SessionState.FAILED,
        }
    ),
    SessionState.PROCESSING: frozenset(
        {
            SessionState.SPEAKING,
            SessionState.LISTENING,
            SessionState.COMPLETED,
            SessionState.CANCELLED,
            SessionState.FAILED,
        }
    ),
    SessionState.SPEAKING: frozenset(
        {
            SessionState.LISTENING,
            SessionState.PROCESSING,
            SessionState.COMPLETED,
            SessionState.CANCELLED,
            SessionState.FAILED,
        }
    ),
    SessionState.COMPLETED: frozenset(),
    SessionState.FAILED: frozenset(),
    SessionState.CANCELLED: frozenset(),
}


def can_transition(current: SessionState, target: SessionState) -> bool:
    return target in ALLOWED_TRANSITIONS[current]


class SessionEventRecord(BaseModel):
    timestamp: datetime = Field(default_factory=lambda: datetime.now(UTC))
    event_type: str
    from_state: SessionState | None = None
    to_state: SessionState | None = None
    detail: str | None = None
    metadata: dict[str, Any] = Field(default_factory=dict)


class CreateSessionRequest(BaseModel):
    """Payload to create a local development or diagnostic voice session."""

    purpose: str = Field(default="diagnostic", min_length=1, max_length=64)
    institute_id: str | None = Field(
        default=None,
        max_length=128,
        description="Allowed only for Super Admin targeting a specific institute.",
    )
    idempotency_key: str | None = Field(default=None, min_length=1, max_length=128)
    metadata: dict[str, str | int | float | bool] = Field(default_factory=dict)


class SessionRecord(BaseModel):
    session_id: str
    institute_id: str
    owner_uid: str
    owner_role: str
    purpose: str
    state: SessionState = SessionState.CREATED
    idempotency_key: str | None = None
    max_duration_seconds: int
    idle_timeout_seconds: int
    created_at: datetime = Field(default_factory=lambda: datetime.now(UTC))
    updated_at: datetime = Field(default_factory=lambda: datetime.now(UTC))
    ended_at: datetime | None = None
    last_error: str | None = None
    metadata: dict[str, str | int | float | bool] = Field(default_factory=dict)
    events: list[SessionEventRecord] = Field(default_factory=list)
