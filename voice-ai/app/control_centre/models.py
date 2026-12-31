"""Control Centre models for incidents, immutable audit logs, and reporting."""

from __future__ import annotations

from datetime import UTC, datetime
from enum import StrEnum
from typing import Any

from pydantic import BaseModel, Field


class IncidentSeverity(StrEnum):
    LOW = "low"
    MEDIUM = "medium"
    HIGH = "high"
    CRITICAL = "critical"


class IncidentStatus(StrEnum):
    OPEN = "open"
    ACKNOWLEDGED = "acknowledged"
    INVESTIGATING = "investigating"
    RESOLVED = "resolved"


class IncidentRecord(BaseModel):
    incident_id: str
    institute_id: str
    dedup_key: str
    severity: IncidentSeverity
    service: str
    title: str
    status: IncidentStatus = IncidentStatus.OPEN
    occurrence_count: int = 1
    resolution_notes: str | None = None
    created_at: datetime = Field(default_factory=lambda: datetime.now(UTC))
    updated_at: datetime = Field(default_factory=lambda: datetime.now(UTC))
    resolved_at: datetime | None = None


class ControlCentreAuditRecord(BaseModel):
    audit_id: str
    institute_id: str
    actor_uid: str
    actor_role: str
    action: str
    resource_ref: str
    outcome: str = "success"
    summary: dict[str, Any] = Field(default_factory=dict)
    created_at: datetime = Field(default_factory=lambda: datetime.now(UTC))
