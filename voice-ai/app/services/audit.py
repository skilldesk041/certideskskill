"""Structured audit logging service matching CertiDesk audit conventions."""

from __future__ import annotations

from datetime import UTC, datetime
from typing import Any, Protocol, runtime_checkable

from app.core.logging import get_logger
from app.utils.redaction import redact_mapping

logger = get_logger("voice_ai.audit")


@runtime_checkable
class AuditLogger(Protocol):
    async def record(
        self,
        *,
        action: str,
        actor_uid: str,
        actor_role: str,
        institute_id: str | None = None,
        target_id: str | None = None,
        metadata: dict[str, Any] | None = None,
    ) -> None: ...


class StructuredAuditLogger:
    """Writes redacted audit records to structured JSON logs (no paid storage in Phase 1)."""

    async def record(
        self,
        *,
        action: str,
        actor_uid: str,
        actor_role: str,
        institute_id: str | None = None,
        target_id: str | None = None,
        metadata: dict[str, Any] | None = None,
    ) -> None:
        event = {
            "ts": datetime.now(UTC).isoformat(),
            "action": action,
            "actor_uid": actor_uid,
            "actor_role": actor_role,
            "institute_id": institute_id,
            "target_id": target_id,
            "metadata": redact_mapping(metadata or {}),
        }
        logger.info("audit_event", extra={"structured_data": event})
