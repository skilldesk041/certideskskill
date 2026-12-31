"""Conversation memory protocol and lightweight in-memory store."""

from __future__ import annotations

from typing import Protocol, runtime_checkable

from app.engines.llm.base import LLMMessage


@runtime_checkable
class ConversationMemory(Protocol):
    async def append(self, session_id: str, message: LLMMessage) -> None: ...

    async def history(self, session_id: str, limit: int = 20) -> list[LLMMessage]: ...

    async def clear(self, session_id: str) -> None: ...


class InMemoryConversationStore:
    """Bounded per-session conversation history to prevent memory leaks."""

    def __init__(self, max_messages_per_session: int = 50) -> None:
        self._max_messages = max_messages_per_session
        self._store: dict[str, list[LLMMessage]] = {}

    async def append(self, session_id: str, message: LLMMessage) -> None:
        messages = self._store.setdefault(session_id, [])
        messages.append(message)
        if len(messages) > self._max_messages:
            del messages[: len(messages) - self._max_messages]

    async def history(self, session_id: str, limit: int = 20) -> list[LLMMessage]:
        messages = self._store.get(session_id, [])
        return list(messages[-limit:])

    async def clear(self, session_id: str) -> None:
        self._store.pop(session_id, None)
