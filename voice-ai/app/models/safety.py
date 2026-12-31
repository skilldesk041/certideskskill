"""Calling safety, consent, suppression, and compliance policy models."""

from __future__ import annotations

from datetime import UTC, datetime, time
from enum import StrEnum

from pydantic import BaseModel, Field


class ConsentStatus(StrEnum):
    GRANTED = "granted"
    DENIED = "denied"
    REVOKED = "revoked"
    UNKNOWN = "unknown"


class EscalationReason(StrEnum):
    RECIPIENT_REQUESTED_HUMAN = "recipient_requested_human"
    PAYMENT_DISPUTE = "payment_dispute"
    MINOR_ANSWERED = "minor_answered"
    DISTRESS_OR_COMPLAINT = "distress_or_complaint"
    REPEATED_FAILURE = "repeated_failure"


class CallingWindow(BaseModel):
    """Permitted local calling hours (e.g., 09:00 to 20:00 IST)."""

    timezone: str = "Asia/Kolkata"
    start_time: time = time(9, 0)
    end_time: time = time(20, 0)
    allowed_weekdays: list[int] = Field(
        default_factory=lambda: [0, 1, 2, 3, 4, 5],
        description="Python weekday ints: 0=Monday .. 6=Sunday",
    )


class SafetyEvaluationRequest(BaseModel):
    institute_id: str
    recipient_id: str
    is_authorized_adult_payer: bool = False
    consent_status: ConsentStatus = ConsentStatus.UNKNOWN
    is_opted_out: bool = False
    is_suppressed: bool = False
    payment_already_received: bool = False
    attempt_count: int = Field(default=0, ge=0)
    max_attempts: int = Field(default=3, ge=1, le=5)
    recording_disclosure_ready: bool = False
    evaluated_at: datetime = Field(default_factory=lambda: datetime.now(UTC))


class SafetyEvaluationResult(BaseModel):
    allowed: bool
    outbound_calling_enabled: bool = False
    blocking_reasons: list[str] = Field(default_factory=list)
    requires_human_escalation: bool = False
    policy_version: str = "phase1-safety-v1"
