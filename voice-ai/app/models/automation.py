"""Typed domain models for Phase 08 Intelligent AI Fee Collection Automation (sandbox only)."""

from __future__ import annotations

from datetime import UTC, datetime
from enum import StrEnum
from typing import Any, Literal

from pydantic import BaseModel, Field


class CampaignState(StrEnum):
    DRAFT = "DRAFT"
    VALIDATING = "VALIDATING"
    REVIEW_REQUIRED = "REVIEW_REQUIRED"
    APPROVED = "APPROVED"
    SCHEDULED = "SCHEDULED"
    RUNNING = "RUNNING"
    PAUSED = "PAUSED"
    COMPLETED = "COMPLETED"
    CANCELLED = "CANCELLED"
    FAILED = "FAILED"


ALLOWED_CAMPAIGN_TRANSITIONS: dict[CampaignState, frozenset[CampaignState]] = {
    CampaignState.DRAFT: frozenset(
        {CampaignState.VALIDATING, CampaignState.REVIEW_REQUIRED, CampaignState.CANCELLED}
    ),
    CampaignState.VALIDATING: frozenset(
        {CampaignState.REVIEW_REQUIRED, CampaignState.FAILED, CampaignState.CANCELLED}
    ),
    CampaignState.REVIEW_REQUIRED: frozenset(
        {CampaignState.APPROVED, CampaignState.DRAFT, CampaignState.CANCELLED}
    ),
    CampaignState.APPROVED: frozenset(
        {CampaignState.SCHEDULED, CampaignState.RUNNING, CampaignState.CANCELLED}
    ),
    CampaignState.SCHEDULED: frozenset(
        {CampaignState.RUNNING, CampaignState.PAUSED, CampaignState.CANCELLED}
    ),
    CampaignState.RUNNING: frozenset(
        {
            CampaignState.PAUSED,
            CampaignState.COMPLETED,
            CampaignState.CANCELLED,
            CampaignState.FAILED,
        }
    ),
    CampaignState.PAUSED: frozenset(
        {CampaignState.RUNNING, CampaignState.CANCELLED}
    ),
    CampaignState.COMPLETED: frozenset(),
    CampaignState.CANCELLED: frozenset(),
    CampaignState.FAILED: frozenset({CampaignState.DRAFT, CampaignState.CANCELLED}),
}


class JobState(StrEnum):
    CREATED = "CREATED"
    VALIDATING = "VALIDATING"
    REVIEW_REQUIRED = "REVIEW_REQUIRED"
    APPROVED = "APPROVED"
    SCHEDULED = "SCHEDULED"
    PROCESSING = "PROCESSING"
    COMPLETED = "COMPLETED"
    SKIPPED = "SKIPPED"
    CANCELLED = "CANCELLED"
    FAILED = "FAILED"
    EXPIRED = "EXPIRED"


TERMINAL_JOB_STATES: frozenset[JobState] = frozenset(
    {
        JobState.COMPLETED,
        JobState.SKIPPED,
        JobState.CANCELLED,
        JobState.FAILED,
        JobState.EXPIRED,
    }
)


class PromiseState(StrEnum):
    PROPOSED = "proposed"
    CONFIRMED = "confirmed"
    PENDING_REVIEW = "pending_review"
    UPCOMING = "upcoming"
    FULFILLED = "fulfilled"
    PARTIALLY_FULFILLED = "partially_fulfilled"
    EXPIRED = "expired"
    CANCELLED = "cancelled"
    DISPUTED = "disputed"


AutomationTrigger = Literal[
    "upcoming_due_date",
    "fee_overdue",
    "requested_callback",
    "payment_promise_review",
    "payment_verification_pending",
    "human_assistance_required",
]

ConversationOutcomeType = Literal[
    "general_fee_enquiry",
    "payment_promise",
    "payment_already_completed_claim",
    "callback_requested",
    "installment_request",
    "financial_difficulty",
    "fee_dispute",
    "human_assistance_requested",
    "wrong_number",
    "opt_out",
    "no_answer",
    "busy",
    "technical_failure",
]


class SyntheticFeeCandidate(BaseModel):
    student_ref: str
    institute_id: str
    display_name: str
    course_name: str = "Full Stack Diploma"
    batch_name: str = "Batch A"
    student_status: str = "active"
    is_minor: bool = False
    has_authorized_adult: bool = True
    consent_granted: bool = True
    opted_out: bool = False
    wrong_number: bool = False
    has_dispute: bool = False
    pending_payment_verification: bool = False
    has_pending_promise: bool = False
    has_active_conversation: bool = False
    has_pending_escalation: bool = False
    reminders_last_7_days: int = 0
    overdue_paise: int = 0
    remaining_paise: int = 0
    upcoming_paise: int = 0
    due_date_iso: str = "2027-01-15"
    is_synthetic: Literal[True] = True


class SuppressionCheckResult(BaseModel):
    suppressed: bool
    reasons: list[str] = Field(default_factory=list)
    categories: list[str] = Field(default_factory=list)
    fail_closed: bool = False


class AutomationRuleRecord(BaseModel):
    rule_id: str
    institute_id: str
    name: str = Field(min_length=1, max_length=100)
    description: str = Field(default="", max_length=240)
    enabled: bool = True
    course_filter: str | None = None
    batch_filter: str | None = None
    eligible_statuses: list[str] = Field(default_factory=lambda: ["active"])
    trigger: AutomationTrigger = "fee_overdue"
    preferred_language: Literal["en", "hi", "hinglish"] = "hinglish"
    agent_id: str = "agent_demo_aria"
    window_start_hour: int = Field(default=9, ge=8, le=18)
    window_end_hour: int = Field(default=19, ge=10, le=20)
    max_reminders_per_7_days: int = Field(default=2, ge=1, le=5)
    budget_limit_usd: float = Field(default=0.50, ge=0.0, le=50.0)
    requires_human_approval: Literal[True] = True
    mandatory_consent_locked: Literal[True] = True
    created_at: datetime = Field(default_factory=lambda: datetime.now(UTC))


class CreateAutomationRuleRequest(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    description: str = Field(default="", max_length=240)
    enabled: bool = True
    course_filter: str | None = None
    batch_filter: str | None = None
    eligible_statuses: list[str] = Field(default_factory=lambda: ["active"])
    trigger: AutomationTrigger = "fee_overdue"
    preferred_language: Literal["en", "hi", "hinglish"] = "hinglish"
    agent_id: str = "agent_demo_aria"
    window_start_hour: int = Field(default=9, ge=8, le=18)
    window_end_hour: int = Field(default=19, ge=10, le=20)
    max_reminders_per_7_days: int = Field(default=2, ge=1, le=5)
    budget_limit_usd: float = Field(default=0.50, ge=0.0, le=50.0)


class CampaignEligibilityPreview(BaseModel):
    campaign_id: str
    total_evaluated: int = 0
    eligible_count: int = 0
    excluded_count: int = 0
    exclusions_by_category: dict[str, int] = Field(default_factory=dict)
    eligible_refs: list[str] = Field(default_factory=list)
    excluded_details: list[dict[str, Any]] = Field(default_factory=list)
    estimated_cost_usd: float = 0.0
    cost_is_estimate: Literal[True] = True
    mode: Literal["sandbox"] = "sandbox"


class CampaignRecord(BaseModel):
    campaign_id: str
    institute_id: str
    name: str = Field(min_length=1, max_length=120)
    rule_id: str | None = None
    agent_id: str = "agent_demo_aria"
    language: Literal["en", "hi", "hinglish"] = "hinglish"
    timezone: str = "Asia/Kolkata"
    state: CampaignState = CampaignState.DRAFT
    scheduled_for_iso: str | None = None
    budget_limit_usd: float = Field(default=0.25, ge=0.0, le=50.0)
    estimated_cost_usd: float = 0.0
    eligible_count: int = 0
    excluded_count: int = 0
    completed_jobs: int = 0
    cancelled_jobs: int = 0
    skipped_jobs: int = 0
    execution_mode: Literal["sandbox"] = "sandbox"
    outbound_calling_enabled: Literal[False] = False
    created_at: datetime = Field(default_factory=lambda: datetime.now(UTC))
    updated_at: datetime = Field(default_factory=lambda: datetime.now(UTC))


class CreateCampaignRequest(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    rule_id: str | None = None
    agent_id: str = "agent_demo_aria"
    language: Literal["en", "hi", "hinglish"] = "hinglish"
    timezone: str = "Asia/Kolkata"
    scheduled_for_iso: str | None = None
    budget_limit_usd: float = Field(default=0.25, ge=0.0, le=50.0)


class CampaignActionRequest(BaseModel):
    action: Literal[
        "submit",
        "approve",
        "schedule",
        "run_sandbox",
        "pause",
        "resume",
        "cancel",
        "archive",
    ]


class AutomationJobRecord(BaseModel):
    job_id: str
    idempotency_key: str
    campaign_id: str
    institute_id: str
    student_ref: str
    state: JobState = JobState.CREATED
    worker_id: str | None = None
    failure_reason: str | None = None
    failure_kind: Literal["infrastructure", "recipient", "suppression", "payment_update"] | None = (
        None
    )
    execution_mode: Literal["sandbox"] = "sandbox"
    created_at: datetime = Field(default_factory=lambda: datetime.now(UTC))
    updated_at: datetime = Field(default_factory=lambda: datetime.now(UTC))
    expires_at: datetime | None = None


class PaymentPromiseRecord(BaseModel):
    promise_id: str
    institute_id: str
    student_ref: str
    recipient_ref: str = "authorized_adult_synthetic"
    promised_amount_paise: int = Field(gt=0)
    verified_paid_paise: int = Field(default=0, ge=0)
    remaining_promised_paise: int = Field(default=0, ge=0)
    promised_date_iso: str
    status: PromiseState = PromiseState.PROPOSED
    conversation_id: str | None = None
    follow_up_ref: str | None = None
    created_at: datetime = Field(default_factory=lambda: datetime.now(UTC))
    updated_at: datetime = Field(default_factory=lambda: datetime.now(UTC))


class CreatePromiseRequest(BaseModel):
    student_ref: str
    promised_amount_paise: int = Field(gt=0)
    promised_date_iso: str
    conversation_id: str | None = None


class PaymentRevalidationRequest(BaseModel):
    student_ref: str
    verified_paid_amount_paise: int = Field(gt=0)
    is_refund: bool = False


class ProcessOutcomeRequest(BaseModel):
    student_ref: str
    outcome: ConversationOutcomeType
    conversation_id: str | None = None
    promised_amount_paise: int | None = None
    promised_date_iso: str | None = None
    note: str | None = Field(default=None, max_length=240)


class StaffNotificationItem(BaseModel):
    notification_id: str
    institute_id: str
    dedup_key: str
    category: str
    message: str
    created_at: datetime = Field(default_factory=lambda: datetime.now(UTC))


class AutomationOverviewMetrics(BaseModel):
    institute_id: str
    mode: Literal["sandbox"] = "sandbox"
    outbound_calling_enabled: Literal[False] = False
    emergency_stop_active: bool = False
    active_rules: int = 0
    draft_campaigns: int = 0
    scheduled_jobs: int = 0
    eligible_records: int = 0
    excluded_records: int = 0
    pending_human_reviews: int = 0
    payment_promises: int = 0
    pending_payment_verifications: int = 0
    suppressed_contacts: int = 0
    completed_sandbox_sessions: int = 0
    failed_jobs: int = 0
    estimated_usage_cost_usd: float = 0.0
    cost_is_estimate: Literal[True] = True
