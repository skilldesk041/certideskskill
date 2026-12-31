"""Session lifecycle engine enforcing valid state transitions and tenant isolation."""

from __future__ import annotations

import asyncio
import secrets
from datetime import UTC, datetime
from typing import Any

from app.core.config import Settings
from app.core.exceptions import (
    AuthorizationError,
    ConflictError,
    InvalidTransitionError,
    NotFoundError,
)
from app.models.auth import AuthenticatedPrincipal
from app.models.session import (
    ACTIVE_STATES,
    TERMINAL_STATES,
    CreateSessionRequest,
    SessionEventRecord,
    SessionRecord,
    SessionState,
    can_transition,
)
from app.repositories.session_store import SessionRepository
from app.services.audit import AuditLogger
from app.services.memory import ConversationMemory
from app.services.metering import UsageMeter, UsageMetric


class SessionManager:
    """Manages voice session creation, ownership checks, state transitions, and cleanup."""

    def __init__(
        self,
        *,
        settings: Settings,
        repository: SessionRepository,
        memory: ConversationMemory,
        audit_logger: AuditLogger,
        usage_meter: UsageMeter,
    ) -> None:
        self._settings = settings
        self._repo = repository
        self._memory = memory
        self._audit = audit_logger
        self._meter = usage_meter
        self._lock = asyncio.Lock()

    async def create_session(
        self,
        principal: AuthenticatedPrincipal,
        request: CreateSessionRequest,
    ) -> SessionRecord:
        target_institute = self._resolve_institute_id(principal, request.institute_id)

        async with self._lock:
            if request.idempotency_key:
                existing = await self._repo.find_by_idempotency_key(
                    target_institute, request.idempotency_key
                )
                if existing is not None:
                    return existing

            global_active = await self._repo.count_active()
            if global_active >= self._settings.voice_ai_max_concurrent_sessions:
                raise ConflictError(
                    "MAX_CONCURRENT_SESSIONS_REACHED",
                    "Global concurrent voice session limit has been reached.",
                )

            inst_active = await self._repo.count_active(institute_id=target_institute)
            if inst_active >= self._settings.voice_ai_max_concurrent_sessions_per_institute:
                raise ConflictError(
                    "INSTITUTE_SESSION_LIMIT_REACHED",
                    "Institute concurrent voice session limit has been reached.",
                )

            session_id = f"VS_{secrets.token_hex(8).upper()}"
            now = datetime.now(UTC)
            record = SessionRecord(
                session_id=session_id,
                institute_id=target_institute,
                owner_uid=principal.uid,
                owner_role=principal.role.value,
                purpose=request.purpose,
                state=SessionState.CREATED,
                idempotency_key=request.idempotency_key,
                max_duration_seconds=self._settings.voice_ai_session_max_duration_seconds,
                idle_timeout_seconds=self._settings.voice_ai_session_idle_timeout_seconds,
                created_at=now,
                updated_at=now,
                metadata=dict(request.metadata),
                events=[
                    SessionEventRecord(
                        timestamp=now,
                        event_type="session_created",
                        to_state=SessionState.CREATED,
                        detail="Session initialized in Phase 1 diagnostic foundation mode.",
                    )
                ],
            )
            await self._repo.save(record)

        await self._audit.record(
            action="VOICE_SESSION_CREATED",
            actor_uid=principal.uid,
            actor_role=principal.role.value,
            institute_id=target_institute,
            target_id=record.session_id,
            metadata={"purpose": record.purpose},
        )
        await self._meter.record(
            UsageMetric(
                institute_id=target_institute,
                session_id=record.session_id,
                metric_type="session_created",
                quantity=1.0,
                unit="count",
            )
        )
        return record

    async def get_session(
        self,
        principal: AuthenticatedPrincipal,
        session_id: str,
    ) -> SessionRecord:
        session = await self._repo.get(session_id)
        if session is None:
            raise NotFoundError("SESSION_NOT_FOUND", "Voice session not found.")
        self._assert_access(principal, session)
        return session

    async def transition(
        self,
        principal: AuthenticatedPrincipal,
        session_id: str,
        target_state: SessionState,
        *,
        detail: str | None = None,
        error: str | None = None,
        metadata: dict[str, Any] | None = None,
    ) -> SessionRecord:
        async with self._lock:
            session = await self._repo.get(session_id)
            if session is None:
                raise NotFoundError("SESSION_NOT_FOUND", "Voice session not found.")
            self._assert_access(principal, session)

            current = session.state
            if not can_transition(current, target_state):
                raise InvalidTransitionError(
                    f"Cannot transition session from {current.value} to {target_state.value}.",
                    details={"from_state": current.value, "to_state": target_state.value},
                )

            now = datetime.now(UTC)
            session.state = target_state
            session.updated_at = now
            if error:
                session.last_error = error
            if target_state in TERMINAL_STATES:
                session.ended_at = now

            session.events.append(
                SessionEventRecord(
                    timestamp=now,
                    event_type="state_changed",
                    from_state=current,
                    to_state=target_state,
                    detail=detail,
                    metadata=metadata or {},
                )
            )
            await self._repo.save(session)

        if target_state in TERMINAL_STATES:
            await self._memory.clear(session_id)
            await self._audit.record(
                action=f"VOICE_SESSION_{target_state.value}",
                actor_uid=principal.uid,
                actor_role=principal.role.value,
                institute_id=session.institute_id,
                target_id=session.session_id,
                metadata={"from_state": current.value, "detail": detail or ""},
            )
        return session

    async def cancel_session(
        self,
        principal: AuthenticatedPrincipal,
        session_id: str,
        *,
        reason: str = "Cancelled by caller.",
    ) -> SessionRecord:
        session = await self.get_session(principal, session_id)
        if session.state in TERMINAL_STATES:
            return session
        return await self.transition(
            principal,
            session_id,
            SessionState.CANCELLED,
            detail=reason,
        )

    async def cleanup_expired_sessions(self) -> int:
        now = datetime.now(UTC)
        cleaned = 0
        for session in await self._repo.list_active():
            age_seconds = (now - session.created_at).total_seconds()
            idle_seconds = (now - session.updated_at).total_seconds()
            if (
                age_seconds >= session.max_duration_seconds
                or idle_seconds >= session.idle_timeout_seconds
            ):
                async with self._lock:
                    current = await self._repo.get(session.session_id)
                    if current is None or current.state not in ACTIVE_STATES:
                        continue
                    prev = current.state
                    current.state = SessionState.CANCELLED
                    current.updated_at = now
                    current.ended_at = now
                    current.events.append(
                        SessionEventRecord(
                            timestamp=now,
                            event_type="session_expired",
                            from_state=prev,
                            to_state=SessionState.CANCELLED,
                            detail="Session expired due to duration or idle timeout.",
                        )
                    )
                    await self._repo.save(current)
                await self._memory.clear(session.session_id)
                cleaned += 1
        return cleaned

    def _resolve_institute_id(
        self,
        principal: AuthenticatedPrincipal,
        requested_institute_id: str | None,
    ) -> str:
        if principal.is_super_admin():
            return requested_institute_id or principal.institute_id or "platform"
        if not principal.institute_id:
            raise AuthorizationError(
                "INSTITUTE_UNASSIGNED",
                "No institute is associated with this account.",
            )
        if requested_institute_id and requested_institute_id != principal.institute_id:
            raise AuthorizationError(
                "CROSS_TENANT_ACCESS_DENIED",
                "Cannot create a voice session for another institute.",
            )
        return principal.institute_id

    def _assert_access(
        self,
        principal: AuthenticatedPrincipal,
        session: SessionRecord,
    ) -> None:
        if principal.is_super_admin():
            return
        if not principal.can_access_institute(session.institute_id):
            raise AuthorizationError(
                "CROSS_TENANT_ACCESS_DENIED",
                "You do not have permission to access this institute's voice session.",
            )
        if session.owner_uid != principal.uid and principal.role.value != "institute_admin":
            raise AuthorizationError(
                "SESSION_OWNERSHIP_REQUIRED",
                "Only the session owner or an institute admin can access this session.",
            )
