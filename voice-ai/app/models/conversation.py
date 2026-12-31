"""Typed domain models for Phase 3 Conversation Intelligence Engine."""

from __future__ import annotations

from datetime import UTC, datetime
from enum import StrEnum
from typing import Any, Literal

from pydantic import BaseModel, Field

from app.engines.llm.base import LLMUsage

ConversationLanguage = Literal["en", "hi", "hinglish"]


class ConversationState(StrEnum):
    INITIALIZED = "INITIALIZED"
    GREETING = "GREETING"
    RECIPIENT_VERIFICATION = "RECIPIENT_VERIFICATION"
    INTENT_DISCOVERY = "INTENT_DISCOVERY"
    FEE_DISCUSSION = "FEE_DISCUSSION"
    CLARIFICATION_REQUIRED = "CLARIFICATION_REQUIRED"
    ACTION_PROPOSED = "ACTION_PROPOSED"
    ACTION_CONFIRMATION = "ACTION_CONFIRMATION"
    HUMAN_ESCALATION = "HUMAN_ESCALATION"
    OPTED_OUT = "OPTED_OUT"
    COMPLETED = "COMPLETED"
    FAILED = "FAILED"
    CANCELLED = "CANCELLED"


class IntentType(StrEnum):
    GREETING = "greeting"
    RECIPIENT_VERIFICATION = "recipient_verification"
    FEE_AMOUNT_ENQUIRY = "fee_amount_enquiry"
    DUE_DATE_ENQUIRY = "due_date_enquiry"
    PAYMENT_ALREADY_COMPLETED = "payment_already_completed"
    PAYMENT_PROMISE = "payment_promise"
    INSTALLMENT_REQUEST = "installment_request"
    FINANCIAL_DIFFICULTY = "financial_difficulty"
    FEE_DISPUTE = "fee_dispute"
    PAYMENT_LINK_REQUEST = "payment_link_request"
    CALLBACK_REQUEST = "callback_request"
    WRONG_NUMBER = "wrong_number"
    NOT_AVAILABLE = "not_available"
    HUMAN_ASSISTANCE_REQUEST = "human_assistance_request"
    OPT_OUT_REQUEST = "opt_out_request"
    CONVERSATION_ENDING = "conversation_ending"
    UNKNOWN_INTENT = "unknown_intent"


class DetectedIntent(BaseModel):
    intent: IntentType
    matched_rule: str | None = None
    # Never fabricate confidence scores: remain None unless reported by a calibrated model.
    confidence: float | None = Field(default=None, ge=0.0, le=1.0)
    score_source: Literal["none", "deterministic_rule", "provider_reported"] = "none"


class IntentClassificationResult(BaseModel):
    primary_intent: IntentType
    intents: list[DetectedIntent] = Field(default_factory=list)
    detected_language: ConversationLanguage = "en"
    is_ambiguous: bool = False
    requires_clarification: bool = False
    requires_escalation: bool = False
    method: Literal["deterministic", "hybrid", "llm"] = "deterministic"


class ExtractedEntities(BaseModel):
    raw_text: str
    monetary_amount_inr: float | None = None
    monetary_raw: str | None = None
    monetary_ambiguous: bool = False
    calendar_date_iso: str | None = None
    relative_date_label: str | None = None
    date_raw: str | None = None
    date_ambiguous: bool = False
    preferred_callback_time: str | None = None
    callback_time_raw: str | None = None
    payment_method: str | None = None
    conversation_language: ConversationLanguage = "en"
    has_payment_promise: bool = False
    payment_promise_note: str | None = None
    dispute_reason: str | None = None
    timezone: str = "Asia/Kolkata"
    needs_confirmation: bool = False
    # Never treat extracted conversational claims as verified payment evidence.
    verified_payment_evidence: Literal[False] = False


class PromptInjectionAssessment(BaseModel):
    blocked: bool = False
    risk_level: Literal["none", "low", "medium", "high"] = "none"
    categories: list[str] = Field(default_factory=list)
    reason: str | None = None


class ToolCallAudit(BaseModel):
    call_id: str
    tool_name: str
    execution_mode: Literal["simulated", "production"] = "simulated"
    status: Literal["completed", "rejected", "failed", "timeout"]
    input_summary: dict[str, Any] = Field(default_factory=dict)
    output_summary: dict[str, Any] = Field(default_factory=dict)
    error_code: str | None = None
    error_message: str | None = None
    idempotency_key: str | None = None
    latency_ms: float = 0.0
    timestamp: datetime = Field(default_factory=lambda: datetime.now(UTC))


class ProposedAction(BaseModel):
    action_id: str
    action_type: Literal[
        "payment_promise",
        "callback",
        "payment_link",
        "human_escalation",
        "opt_out",
    ]
    summary: str
    parameters: dict[str, Any] = Field(default_factory=dict)
    status: Literal["proposed", "confirmed", "rejected", "simulated"] = "proposed"
    execution_mode: Literal["simulated"] = "simulated"
    requires_confirmation: bool = True
    created_at: datetime = Field(default_factory=lambda: datetime.now(UTC))


class ResponseValidationResult(BaseModel):
    passed: bool
    checks: dict[str, bool] = Field(default_factory=dict)
    violations: list[str] = Field(default_factory=list)
    fallback_used: bool = False


class AgentPolicyConfig(BaseModel):
    policy_version: str = "1.0.0"
    institute_name: str = "CertiDesk Demo Institute"
    assistant_name: str = "Aria"
    preferred_language: ConversationLanguage = "hinglish"
    conversation_purpose: str = "polite fee reminder and enquiry assistance"
    greeting: str | None = None
    speaking_style: str = "polite, concise, calm, professional"
    max_response_length: int = Field(default=320, ge=80, le=1000)
    human_escalation_rules: str = (
        "Escalate fee disputes, financial difficulties, repeated misunderstandings, "
        "or explicit requests for a human representative."
    )
    closing_message: str | None = None


class ConversationTurn(BaseModel):
    turn_id: str
    utterance_id: str | None = None
    role: Literal["user", "assistant"]
    content: str
    language: ConversationLanguage = "en"
    timestamp: datetime = Field(default_factory=lambda: datetime.now(UTC))
    intents: list[IntentType] = Field(default_factory=list)
    state_after: ConversationState | None = None
    deterministic: bool = False
    provider: str | None = None
    model: str | None = None
    usage: LLMUsage | None = None
    latency_ms: float | None = None
    ttft_ms: float | None = None


class ConversationSummary(BaseModel):
    session_id: str
    institute_id: str
    conversation_language: ConversationLanguage
    final_intent: IntentType
    final_state: ConversationState
    recipient_verified: bool
    conversation_outcome: str
    proposed_payment_promise: dict[str, Any] | None = None
    proposed_callback: dict[str, Any] | None = None
    dispute_status: Literal["none", "raised_needs_review"] = "none"
    human_escalation_required: bool = False
    opt_out_status: bool = False
    fee_mutation_applied: Literal[False] = False
    execution_mode: Literal["simulated"] = "simulated"
    total_turns: int = 0
    processing_duration_ms: float = 0.0
    total_prompt_tokens: int = 0
    total_completion_tokens: int = 0
    total_tokens: int = 0
    estimated_cost_usd: float = 0.0
    cost_is_estimate: Literal[True] = True
    usage_sources: list[str] = Field(default_factory=list)
    generated_at: datetime = Field(default_factory=lambda: datetime.now(UTC))


class CreateConversationRequest(BaseModel):
    institute_id: str | None = Field(default=None, max_length=128)
    provider: str | None = Field(default=None, max_length=64)
    model: str | None = Field(default=None, max_length=128)
    timezone: str | None = Field(default=None, max_length=64)
    policy: AgentPolicyConfig | None = None
    synthetic_student_ref: str = Field(default="STU-DEMO-001", max_length=64)


class SendMessageRequest(BaseModel):
    text: str = Field(min_length=1, max_length=2000)
    utterance_id: str | None = Field(default=None, max_length=128)
    language_hint: ConversationLanguage | None = None
    stream: bool = False
    provider: str | None = Field(default=None, max_length=64)
    model: str | None = Field(default=None, max_length=128)


class ConversationMessageResponse(BaseModel):
    session_id: str
    utterance_id: str
    reply: str
    sentences: list[str] = Field(default_factory=list)
    state: ConversationState
    previous_state: ConversationState
    language: ConversationLanguage
    intent_result: IntentClassificationResult
    entities: ExtractedEntities
    injection_assessment: PromptInjectionAssessment
    tool_calls: list[ToolCallAudit] = Field(default_factory=list)
    proposed_actions: list[ProposedAction] = Field(default_factory=list)
    validation: ResponseValidationResult
    deterministic: bool = False
    provider: str
    model: str
    usage: LLMUsage
    latency_ms: float
    ttft_ms: float | None = None
    duplicate_ignored: bool = False
    cancelled: bool = False
    execution_mode: Literal["simulated"] = "simulated"
