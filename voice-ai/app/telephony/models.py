"""Validated 16-state call lifecycle models, eligibility contracts, and compliance checklist."""

from __future__ import annotations

from datetime import UTC, datetime
from enum import StrEnum
from typing import Literal

from pydantic import BaseModel, Field


class CallState(StrEnum):
    CREATED = "CREATED"
    VALIDATING = "VALIDATING"
    BLOCKED = "BLOCKED"
    QUEUED = "QUEUED"
    CONNECTING = "CONNECTING"
    RINGING = "RINGING"
    ANSWERED = "ANSWERED"
    ACTIVE = "ACTIVE"
    ON_HOLD = "ON_HOLD"
    COMPLETING = "COMPLETING"
    COMPLETED = "COMPLETED"
    BUSY = "BUSY"
    NO_ANSWER = "NO_ANSWER"
    REJECTED = "REJECTED"
    FAILED = "FAILED"
    CANCELLED = "CANCELLED"


TERMINAL_CALL_STATES: frozenset[CallState] = frozenset(
    {
        CallState.BLOCKED,
        CallState.COMPLETED,
        CallState.BUSY,
        CallState.NO_ANSWER,
        CallState.REJECTED,
        CallState.FAILED,
        CallState.CANCELLED,
    }
)

ACTIVE_CALL_STATES: frozenset[CallState] = frozenset(
    {
        CallState.CREATED,
        CallState.VALIDATING,
        CallState.QUEUED,
        CallState.CONNECTING,
        CallState.RINGING,
        CallState.ANSWERED,
        CallState.ACTIVE,
        CallState.ON_HOLD,
        CallState.COMPLETING,
    }
)

ALLOWED_CALL_TRANSITIONS: dict[CallState, frozenset[CallState]] = {
    CallState.CREATED: frozenset({CallState.VALIDATING, CallState.CANCELLED, CallState.FAILED}),
    CallState.VALIDATING: frozenset(
        {CallState.BLOCKED, CallState.QUEUED, CallState.CANCELLED, CallState.FAILED}
    ),
    CallState.QUEUED: frozenset(
        {CallState.CONNECTING, CallState.CANCELLED, CallState.FAILED}
    ),
    CallState.CONNECTING: frozenset(
        {
            CallState.RINGING,
            CallState.BUSY,
            CallState.NO_ANSWER,
            CallState.REJECTED,
            CallState.FAILED,
            CallState.CANCELLED,
        }
    ),
    CallState.RINGING: frozenset(
        {
            CallState.ANSWERED,
            CallState.BUSY,
            CallState.NO_ANSWER,
            CallState.REJECTED,
            CallState.FAILED,
            CallState.CANCELLED,
        }
    ),
    CallState.ANSWERED: frozenset(
        {CallState.ACTIVE, CallState.COMPLETING, CallState.FAILED, CallState.CANCELLED}
    ),
    CallState.ACTIVE: frozenset(
        {CallState.ON_HOLD, CallState.COMPLETING, CallState.FAILED, CallState.CANCELLED}
    ),
    CallState.ON_HOLD: frozenset(
        {CallState.ACTIVE, CallState.COMPLETING, CallState.FAILED, CallState.CANCELLED}
    ),
    CallState.COMPLETING: frozenset({CallState.COMPLETED, CallState.FAILED}),
    CallState.BLOCKED: frozenset(),
    CallState.COMPLETED: frozenset(),
    CallState.BUSY: frozenset(),
    CallState.NO_ANSWER: frozenset(),
    CallState.REJECTED: frozenset(),
    CallState.FAILED: frozenset(),
    CallState.CANCELLED: frozenset(),
}


def can_transition_call(current: CallState, target: CallState) -> bool:
    return target in ALLOWED_CALL_TRANSITIONS[current]


def mask_contact(contact: str) -> str:
    """Mask phone identifiers in call history views."""
    cleaned = contact.strip()
    if len(cleaned) <= 4:
        return "****"
    return f"{'*' * max(2, len(cleaned) - 4)}{cleaned[-4:]}"


class CallEligibilityInput(BaseModel):
    institute_id: str
    recipient_ref: str
    masked_contact: str | None = None
    is_sandbox: bool = True
    approved_adult_admin: bool = False
    provider_name: str = "sandbox"
    provider_available: bool = False
    provider_compliant: bool = False
    authorized_adult_recipient: bool = False
    explicit_consent_granted: bool = False
    valid_contact_info: bool = False
    opted_out: bool = False
    suppressed: bool = False
    within_permitted_hours: bool = False
    within_frequency_limit: bool = False
    has_active_call: bool = False
    fee_status_verified: bool = False
    pending_payment_verification: bool = False
    fee_dispute_active: bool = False
    budget_available: bool = False


class CallEligibilityResult(BaseModel):
    eligible: bool
    is_sandbox: bool
    blocking_reasons: list[str] = Field(default_factory=list)
    fail_closed: bool = True


class CallCostBreakdown(BaseModel):
    ringing_duration_s: float = 0.0
    connected_duration_s: float = 0.0
    billed_duration_s: float = 0.0
    telephony_cost_usd: float = 0.0
    stt_cost_usd: float = 0.0
    llm_cost_usd: float = 0.0
    tts_cost_usd: float = 0.0
    estimated_total_usd: float = 0.0
    cost_is_estimate: bool = True


class CallRecord(BaseModel):
    call_id: str
    provider_call_ref: str | None = None
    institute_id: str
    owner_uid: str
    agent_version: str = "v1-sandbox"
    recipient_ref: str
    masked_contact: str
    direction: Literal["outbound", "inbound"] = "outbound"
    provider: str = "sandbox"
    state: CallState = CallState.CREATED
    provider_status: str = "initialized"
    conversation_status: str = "idle"
    is_sandbox: bool = True
    recording_enabled: bool = False
    idempotency_key: str | None = None
    termination_reason: str | None = None
    outcome: str | None = None
    cost: CallCostBreakdown = Field(default_factory=CallCostBreakdown)
    created_at: datetime = Field(default_factory=lambda: datetime.now(UTC))
    updated_at: datetime = Field(default_factory=lambda: datetime.now(UTC))
    answered_at: datetime | None = None
    ended_at: datetime | None = None


class ComplianceItem(BaseModel):
    key: str
    title: str
    category: str
    verified: bool = False
    notes: str


def build_default_compliance_checklist() -> list[ComplianceItem]:
    return [
        ComplianceItem(
            key="indian_telecom_compliance",
            title="Indian Telecom Regulatory Compliance (TRAI)",
            category="regulatory",
            notes="Must be verified by legal/admin before enabling real outbound calls.",
        ),
        ComplianceItem(
            key="dlt_voice_registration",
            title="DLT / Voice DLT Registration",
            category="regulatory",
            notes="Do not assume fee reminders are automatically exempt.",
        ),
        ComplianceItem(
            key="provider_onboarding",
            title="Authorized Provider Onboarding",
            category="provider",
            notes="Complete KYC and API contract onboarding with Exotel/Knowlarity/Twilio.",
        ),
        ComplianceItem(
            key="approved_caller_identity",
            title="Verified Caller Identity / CLI",
            category="provider",
            notes="Arbitrary caller ID spoofing is strictly prohibited.",
        ),
        ComplianceItem(
            key="recipient_consent",
            title="Explicit Recipient Consent Workflow",
            category="privacy",
            notes="Verified adult fee payer consent required before dialing.",
        ),
        ComplianceItem(
            key="suppression_opt_out",
            title="Opt-Out & Contact Suppression List",
            category="privacy",
            notes="Honored server-side prior to every call attempt.",
        ),
        ComplianceItem(
            key="permitted_hours_limits",
            title="Permitted Calling Hours & Frequency Caps",
            category="safety",
            notes="Enforced in Asia/Kolkata timezone.",
        ),
        ComplianceItem(
            key="ai_disclosure_recording",
            title="AI Identity Disclosure & Recording Consent",
            category="safety",
            notes="Automated AI disclosure mandatory; recording disabled by default.",
        ),
    ]
