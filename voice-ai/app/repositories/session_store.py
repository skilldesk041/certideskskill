"""Session repository protocol and in-memory implementation for Phase 1."""

from __future__ import annotations

from typing import Protocol, runtime_checkable

from app.models.session import ACTIVE_STATES, SessionRecord


@runtime_checkable
class SessionRepository(Protocol):
    async def save(self, session: SessionRecord) -> None: ...

    async def get(self, session_id: str) -> SessionRecord | None: ...

    async def find_by_idempotency_key(
        self, institute_id: str, idempotency_key: str
    ) -> SessionRecord | None: ...

    async def count_active(self, institute_id: str | None = None) -> int: ...

    async def list_active(self) -> list[SessionRecord]: ...

    async def delete(self, session_id: str) -> None: ...


class InMemorySessionRepository:
    """Zero-cost local development session store."""

    def __init__(self) -> None:
        self._sessions: dict[str, SessionRecord] = {}
        self._idempotency_index: dict[tuple[str, str], str] = {}

    async def save(self, session: SessionRecord) -> None:
        self._sessions[session.session_id] = session
        if session.idempotency_key:
            self._idempotency_index[(session.institute_id, session.idempotency_key)] = (
                session.session_id
            )

    async def get(self, session_id: str) -> SessionRecord | None:
        return self._sessions.get(session_id)

    async def find_by_idempotency_key(
        self, institute_id: str, idempotency_key: str
    ) -> SessionRecord | None:
        session_id = self._idempotency_index.get((institute_id, idempotency_key))
        if not session_id:
            return None
        return self._sessions.get(session_id)

    async def count_active(self, institute_id: str | None = None) -> int:
        count = 0
        for session in self._sessions.values():
            if session.state not in ACTIVE_STATES:
                continue
            if institute_id is not None and session.institute_id != institute_id:
                continue
            count += 1
        return count

    async def list_active(self) -> list[SessionRecord]:
        return [s for s in self._sessions.values() if s.state in ACTIVE_STATES]

    async def delete(self, session_id: str) -> None:
        session = self._sessions.pop(session_id, None)
        if session and session.idempotency_key:
            self._idempotency_index.pop((session.institute_id, session.idempotency_key), None)
