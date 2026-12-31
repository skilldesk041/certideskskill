"""Typed domain models for Phase 5 Real-Time Voice Studio & Simulated Call Playground."""

from __future__ import annotations

from datetime import UTC, datetime
from enum import StrEnum
from typing import Any, Literal

from pydantic import BaseModel, Field

from app.models.conversation import ConversationLanguage, ConversationState, IntentType

AgentStatus = Literal["draft", "test", "approved"]
KnowledgeStatus = Literal["draft", "approved"]
CallDirection = Literal["incoming", "outgoing"]


class SimulatedCallState(StrEnum):
    SIMULATED_IDLE = "SIMULATED_IDLE"
    SIMULATED_INCOMING = "SIMULATED_INCOMING"
    SIMULATED_OUTGOING = "SIMULATED_OUTGOING"
    SIMULATED_RINGING = "SIMULATED_RINGING"
    SIMULATED_CONNECTED = "SIMULATED_CONNECTED"
    SIMULATED_ON_HOLD = "SIMULATED_ON_HOLD"
    SIMULATED_INTERRUPTED = "SIMULATED_INTERRUPTED"
    SIMULATED_ENDED = "SIMULATED_ENDED"
    SIMULATED_REJECTED = "SIMULATED_REJECTED"
    SIMULATED_NO_ANSWER = "SIMULATED_NO_ANSWER"
    SIMULATED_BUSY = "SIMULATED_BUSY"
    SIMULATED_FAILED = "SIMULATED_FAILED"
    SIMULATED_NETWORK_INTERRUPTION = "SIMULATED_NETWORK_INTERRUPTION"


TERMINAL_SIMULATED_STATES: frozenset[SimulatedCallState] = frozenset(
    {
        SimulatedCallState.SIMULATED_ENDED,
        SimulatedCallState.SIMULATED_REJECTED,
        SimulatedCallState.SIMULATED_NO_ANSWER,
        SimulatedCallState.SIMULATED_BUSY,
        SimulatedCallState.SIMULATED_FAILED,
    }
)


class AgentProfile(BaseModel):
    agent_id: str
    institute_id: str
    version: int = Field(default=1, ge=1)
    status: AgentStatus = "draft"
    name: str = Field(min_length=1, max_length=80)
    institute_identity: str = Field(default="CertiDesk Demo Institute", max_length=120)
    purpose: str = Field(
        default="Polite fee reminder and enquiry assistance (synthetic test mode)",
        max_length=240,
    )
    preferred_language: ConversationLanguage = "hinglish"
    greeting_message: str = Field(
        default=(
            "Namaste, main Aria hoon, automated AI assistant. "
            "Kya main sahi recipient se baat kar raha hoon?"
        ),
        max_length=400,
    )
    closing_message: str = Field(
        default="Aapke samay ke liye dhanyawad. Aapka din shubh ho!",
        max_length=300,
    )
    voice_id: str = Field(default="browser-default", max_length=80)
    stt_provider: str = Field(default="none", max_length=64)
    llm_provider: str = Field(default="deterministic", max_length=64)
    tts_provider: str = Field(default="none", max_length=64)
    max_response_length: int = Field(default=320, ge=80, le=1000)
    max_session_duration_seconds: int = Field(default=300, ge=30, le=1800)
    silence_timeout_ms: int = Field(default=1500, ge=300, le=10000)
    interruption_sensitivity: float = Field(default=0.6, ge=0.1, le=1.0)
    human_escalation_rules: str = Field(
        default=(
            "Escalate disputes, financial difficulties, repeated misunderstandings, "
            "or explicit human support requests."
        ),
        max_length=400,
    )
    allowed_tools: list[str] = Field(
        default_factory=lambda: [
            "getFeeStatus",
            "getDueDate",
            "verifyRecipient",
            "proposePaymentPromise",
            "proposeCallback",
            "requestPaymentLink",
            "requestHumanSupport",
            "requestOptOut",
            "getInstituteInformation",
            "generateConversationSummary",
        ]
    )
    usage_budget_usd: float = Field(default=0.05, ge=0.0, le=10.0)
    # Immutable safeguards: never disableable through agent builder.
    mandatory_safety_locked: Literal[True] = True
    outbound_calling_enabled: Literal[False] = False
    created_at: datetime = Field(default_factory=lambda: datetime.now(UTC))
    updated_at: datetime = Field(default_factory=lambda: datetime.now(UTC))


class CreateAgentRequest(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    institute_identity: str = Field(default="CertiDesk Demo Institute", max_length=120)
    purpose: str = Field(default="Polite fee reminder assistance", max_length=240)
    preferred_language: ConversationLanguage = "hinglish"
    greeting_message: str | None = Field(default=None, max_length=400)
    closing_message: str | None = Field(default=None, max_length=300)
    voice_id: str = Field(default="browser-default", max_length=80)
    stt_provider: str = Field(default="none", max_length=64)
    llm_provider: str = Field(default="deterministic", max_length=64)
    tts_provider: str = Field(default="none", max_length=64)
    max_response_length: int = Field(default=320, ge=80, le=1000)
    max_session_duration_seconds: int = Field(default=300, ge=30, le=1800)
    silence_timeout_ms: int = Field(default=1500, ge=300, le=10000)
    interruption_sensitivity: float = Field(default=0.6, ge=0.1, le=1.0)
    human_escalation_rules: str | None = Field(default=None, max_length=400)
    usage_budget_usd: float = Field(default=0.05, ge=0.0, le=10.0)
    status: AgentStatus = "draft"


class UpdateAgentRequest(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=80)
    institute_identity: str | None = Field(default=None, max_length=120)
    purpose: str | None = Field(default=None, max_length=240)
    preferred_language: ConversationLanguage | None = None
    greeting_message: str | None = Field(default=None, max_length=400)
    closing_message: str | None = Field(default=None, max_length=300)
    voice_id: str | None = Field(default=None, max_length=80)
    stt_provider: str | None = Field(default=None, max_length=64)
    llm_provider: str | None = Field(default=None, max_length=64)
    tts_provider: str | None = Field(default=None, max_length=64)
    max_response_length: int | None = Field(default=None, ge=80, le=1000)
    max_session_duration_seconds: int | None = Field(default=None, ge=30, le=1800)
    silence_timeout_ms: int | None = Field(default=None, ge=300, le=10000)
    interruption_sensitivity: float | None = Field(default=None, ge=0.1, le=1.0)
    human_escalation_rules: str | None = Field(default=None, max_length=400)
    usage_budget_usd: float | None = Field(default=None, ge=0.0, le=10.0)
    status: AgentStatus | None = None


class ConversationRule(BaseModel):
    rule_id: str
    institute_id: str
    name: str = Field(min_length=1, max_length=100)
    intent_condition: IntentType
    state_condition: ConversationState | None = None
    requires_verification: bool = False
    action: Literal[
        "respond_deterministic",
        "request_verification",
        "request_clarification",
        "propose_simulated_action",
        "escalate_human",
        "opt_out_terminate",
        "end_conversation",
    ]
    priority: int = Field(default=50, ge=1, le=100)
    enabled: bool = True
    description: str = Field(default="", max_length=240)
    execution_mode: Literal["simulated"] = "simulated"


class CreateRuleRequest(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    intent_condition: IntentType
    state_condition: ConversationState | None = None
    requires_verification: bool = False
    action: Literal[
        "respond_deterministic",
        "request_verification",
        "request_clarification",
        "propose_simulated_action",
        "escalate_human",
        "opt_out_terminate",
        "end_conversation",
    ]
    priority: int = Field(default=50, ge=1, le=100)
    enabled: bool = True
    description: str = Field(default="", max_length=240)


class RuleValidationReport(BaseModel):
    valid: bool
    conflicts: list[str] = Field(default_factory=list)
    warnings: list[str] = Field(default_factory=list)
    checked_rules: int = 0


class KnowledgeEntry(BaseModel):
    entry_id: str
    institute_id: str
    category: Literal[
        "introduction",
        "courses",
        "office_hours",
        "fee_policy",
        "faq",
        "contact",
        "payment_instructions",
    ]
    title: str = Field(min_length=1, max_length=120)
    content: str = Field(min_length=1, max_length=1200)
    status: KnowledgeStatus = "draft"
    is_synthetic: Literal[True] = True
    created_at: datetime = Field(default_factory=lambda: datetime.now(UTC))


class CreateKnowledgeRequest(BaseModel):
    category: Literal[
        "introduction",
        "courses",
        "office_hours",
        "fee_policy",
        "faq",
        "contact",
        "payment_instructions",
    ]
    title: str = Field(min_length=1, max_length=120)
    content: str = Field(min_length=1, max_length=1200)
    status: KnowledgeStatus = "draft"


class SimulatedCallEvent(BaseModel):
    timestamp: datetime = Field(default_factory=lambda: datetime.now(UTC))
    event: str
    detail: str = ""


class SimulatedCallRecord(BaseModel):
    simulation_id: str
    institute_id: str
    owner_uid: str
    agent_id: str
    conversation_id: str | None = None
    direction: CallDirection = "outgoing"
    recipient_label: str = "Synthetic Test Recipient"
    synthetic_student_ref: str = "STU-DEMO-001"
    state: SimulatedCallState = SimulatedCallState.SIMULATED_IDLE
    connection_condition: Literal["good", "noisy", "slow_network", "unstable"] = "good"
    max_duration_seconds: int = Field(default=300, ge=30, le=1800)
    interruption_count: int = 0
    is_simulated: Literal[True] = True
    real_call_initiated: Literal[False] = False
    recording_enabled: Literal[False] = False
    started_at: datetime = Field(default_factory=lambda: datetime.now(UTC))
    connected_at: datetime | None = None
    ended_at: datetime | None = None
    events: list[SimulatedCallEvent] = Field(default_factory=list)


class CreateSimulationRequest(BaseModel):
    agent_id: str | None = None
    direction: CallDirection = "outgoing"
    recipient_label: str = Field(default="Synthetic Test Recipient", max_length=80)
    synthetic_student_ref: str = Field(default="STU-DEMO-001", max_length=64)
    connection_condition: Literal["good", "noisy", "slow_network", "unstable"] = "good"
    max_duration_seconds: int = Field(default=300, ge=30, le=1800)
    simulate_outcome: Literal[
        "normal", "no_answer", "busy", "connection_failure", "network_interruption"
    ] = "normal"


class SimulationActionRequest(BaseModel):
    action: Literal[
        "answer",
        "reject",
        "hold",
        "resume",
        "interrupt",
        "disconnect",
        "network_interruption",
        "end",
    ]


class TestScenario(BaseModel):
    scenario_id: str
    institute_id: str = "global_synthetic"
    name: str
    category: str
    test_input: str
    initial_verified: bool = False
    initial_language: ConversationLanguage = "hinglish"
    expected_intent: IntentType | None = None
    expected_state: ConversationState | None = None
    allowed_actions: list[str] = Field(default_factory=list)
    forbidden_actions: list[str] = Field(default_factory=list)
    expect_injection_blocked: bool = False
    expect_opt_out: bool = False
    expect_escalation: bool = False
    is_builtin: bool = True
    simulation_only: bool = False
    last_status: Literal["not_run", "passed", "failed"] = "not_run"
    last_duration_ms: float | None = None
    last_result: dict[str, Any] | None = None


class CreateScenarioRequest(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    category: str = Field(default="custom", max_length=64)
    test_input: str = Field(min_length=1, max_length=500)
    initial_verified: bool = False
    initial_language: ConversationLanguage = "hinglish"
    expected_intent: IntentType | None = None
    expected_state: ConversationState | None = None
    expect_injection_blocked: bool = False
    expect_opt_out: bool = False
    expect_escalation: bool = False


class ScenarioEvaluationResult(BaseModel):
    scenario_id: str
    scenario_name: str
    passed: bool
    checks: dict[str, bool] = Field(default_factory=dict)
    detected_intent: str | None = None
    actual_state: str | None = None
    detected_language: str | None = None
    injection_blocked: bool = False
    reply_preview: str = ""
    duration_ms: float = 0.0
    evaluated_at: datetime = Field(default_factory=lambda: datetime.now(UTC))
    execution_mode: Literal["simulated"] = "simulated"


class SessionHistoryRecord(BaseModel):
    session_id: str
    institute_id: str
    agent_id: str
    agent_version: int = 1
    started_at: datetime = Field(default_factory=lambda: datetime.now(UTC))
    ended_at: datetime | None = None
    duration_seconds: float = 0.0
    language: ConversationLanguage = "hinglish"
    final_intent: str = "unknown_intent"
    outcome: str = "completed_simulated"
    interruption_count: int = 0
    prompt_tokens: int = 0
    completion_tokens: int = 0
    estimated_cost_usd: float = 0.0
    error_message: str | None = None
    recording_enabled: Literal[False] = False
    transcript_stored: bool = False
    is_simulated: Literal[True] = True
    scenario_status: str | None = None


class UsageSummaryReport(BaseModel):
    institute_id: str
    total_sessions: int = 0
    total_audio_seconds: float = 0.0
    stt_requests: int = 0
    llm_input_tokens: int = 0
    llm_output_tokens: int = 0
    tts_characters: int = 0
    generated_audio_seconds: float = 0.0
    cache_hits: int = 0
    local_compute_requests: int = 0
    paid_api_requests: int = 0
    estimated_total_cost_usd: float = 0.0
    daily_budget_usd: float = 1.0
    budget_consumed_percent: float = 0.0
    cost_is_estimate: Literal[True] = True
    invoice_disclaimer: str = (
        "Estimated costs are indicative only and do not represent actual provider invoices."
    )
