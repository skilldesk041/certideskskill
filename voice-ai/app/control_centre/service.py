"""Centralized analytics aggregation, incident deduplication, audit log, and safe CSV export."""

from __future__ import annotations

import csv
import io
import secrets
from datetime import UTC, datetime
from typing import Any

from app.control_centre.models import (
    ControlCentreAuditRecord,
    IncidentRecord,
    IncidentSeverity,
    IncidentStatus,
)
from app.core.exceptions import AuthorizationError, NotFoundError
from app.utils.redaction import redact_mapping

_FORMULA_PREFIXES = ("=", "+", "-", "@", "\t", "\r")


def sanitize_csv_cell(value: object) -> str:
    """Prevent spreadsheet formula injection in CSV/Excel exports."""
    text = "" if value is None else str(value)
    if text and text[0] in _FORMULA_PREFIXES:
        return f"'{text}"
    return text


def build_safe_csv(headers: list[str], rows: list[list[object]]) -> str:
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow([sanitize_csv_cell(h) for h in headers])
    for row in rows:
        writer.writerow([sanitize_csv_cell(cell) for cell in row])
    return buf.getvalue()


class ControlCentreService:
    """Owns deduplicated incidents, immutable redacted audit entries, and safe reporting."""

    def __init__(self) -> None:
        self._incidents: dict[str, IncidentRecord] = {}
        self._dedup_index: dict[str, str] = {}
        self._audit_logs: list[ControlCentreAuditRecord] = []

    def record_incident(
        self,
        *,
        institute_id: str,
        severity: IncidentSeverity,
        service: str,
        title: str,
    ) -> IncidentRecord:
        dedup_key = f"{institute_id}:{service.lower()}:{severity.value}:{title.strip().lower()}"
        existing_id = self._dedup_index.get(dedup_key)
        if existing_id and existing_id in self._incidents:
            existing = self._incidents[existing_id]
            if existing.status != IncidentStatus.RESOLVED:
                existing.occurrence_count += 1
                existing.updated_at = datetime.now(UTC)
                return existing

        incident_id = f"INC_{secrets.token_hex(5).upper()}"
        record = IncidentRecord(
            incident_id=incident_id,
            institute_id=institute_id,
            dedup_key=dedup_key,
            severity=severity,
            service=service,
            title=title.strip(),
        )
        self._incidents[incident_id] = record
        self._dedup_index[dedup_key] = incident_id
        return record

    def update_incident_status(
        self,
        *,
        incident_id: str,
        status: IncidentStatus,
        institute_id: str | None,
        is_super_admin: bool,
        resolution_notes: str | None = None,
    ) -> IncidentRecord:
        record = self._incidents.get(incident_id)
        if record is None:
            raise NotFoundError("INCIDENT_NOT_FOUND", "Incident not found.")
        if not is_super_admin and record.institute_id != institute_id:
            raise AuthorizationError(
                "CROSS_TENANT_ACCESS_DENIED",
                "Cannot modify another institute's incident.",
            )
        now = datetime.now(UTC)
        record.status = status
        record.updated_at = now
        if resolution_notes:
            record.resolution_notes = resolution_notes
        if status == IncidentStatus.RESOLVED:
            record.resolved_at = now
        return record

    def list_incidents(
        self,
        *,
        institute_id: str | None,
        is_super_admin: bool,
    ) -> list[IncidentRecord]:
        items = [
            i for i in self._incidents.values() if is_super_admin or i.institute_id == institute_id
        ]
        items.sort(key=lambda i: i.updated_at, reverse=True)
        return items

    def append_audit(
        self,
        *,
        institute_id: str,
        actor_uid: str,
        actor_role: str,
        action: str,
        resource_ref: str,
        outcome: str = "success",
        summary: dict[str, Any] | None = None,
    ) -> ControlCentreAuditRecord:
        entry = ControlCentreAuditRecord(
            audit_id=f"AUD_{secrets.token_hex(5).upper()}",
            institute_id=institute_id,
            actor_uid=actor_uid,
            actor_role=actor_role,
            action=action,
            resource_ref=resource_ref,
            outcome=outcome,
            summary=redact_mapping(summary or {}),
        )
        self._audit_logs.append(entry)
        return entry

    def list_audit_logs(
        self,
        *,
        institute_id: str | None,
        is_super_admin: bool,
        limit: int = 100,
    ) -> list[ControlCentreAuditRecord]:
        items = [
            a for a in self._audit_logs if is_super_admin or a.institute_id == institute_id
        ]
        return list(reversed(items[-limit:]))
