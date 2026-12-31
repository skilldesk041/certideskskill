"""Session-scoped, tenant-isolated conversation memory with rolling summarization."""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import UTC, datetime
from typing import Any

from app.core.exceptions import AuthorizationError
from app.engines.llm.base import LLMMessage
from app.models.conversation import (
    AgentPolicyConfig,
    ConversationLanguage,
    ConversationState,
    ConversationTurn,
    IntentType,
    ProposedAction,
    ToolCallAudit,
)


@dataclass
class ConversationSessionMemory:
    session_id: str
    institute_id: str
    owner_uid: str
    timezone: str = "Asia/Kolkata"
    language: ConversationLanguage = "hinglish"
    state: ConversationState = ConversationState.INITIALIZED
    policy: AgentPolicyConfig = field(default_factory=AgentPolicyConfig)
    provider_override: str | None = None
    model_override: str | None = None
    synthetic_student_ref: str = "STU-DEMO-001"
    recipient_verified: bool = False
    current_intent: IntentType | None = None
    pending_clarification: str | None = None
    previous_questions: list[str] = field(default_factory=list)
    proposed_actions: list[ProposedAction] = field(default_factory=list)
    tool_audits: list[ToolCallAudit] = field(default_factory=list)
    summary: str = ""
    turns: list[ConversationTurn] = field(default_factory=list)
    processed_utterance_ids: set[str] = field(default_factory=set)
    dispute_status: str = "none"
    dispute_reason: str | None = None
    human_escalation_required: bool = False
    opted_out: bool = False
    total_prompt_tokens: int = 0
    total_completion_tokens: int = 0
    total_tokens: int = 0
    estimated_cost_usd: float = 0.0
    usage_sources: set[str] = field(default_factory=set)
    total_processing_ms: float = 0.0
    created_at: datetime = field(default_factory=lambda: datetime.now(UTC))
    updated_at: datetime = field(default_factory=lambda: datetime.now(UTC))
    # Explicit policy marker: conversation data is never retained for model training.
    training_opt_out: bool = True

    def add_turn(self, turn: ConversationTurn, *, max_turns_in_memory: int = 40) -> None:
        self.turns.append(turn)
        if turn.role == "assistant" and "?" in turn.content:
            self.previous_questions.append(turn.content[:140])
            self.previous_questions = self.previous_questions[-8:]
        self.updated_at = datetime.now(UTC)
        if len(self.turns) > max_turns_in_memory:
            overflow = self.turns[: len(self.turns) - max_turns_in_memory]
            self.turns = self.turns[-max_turns_in_memory:]
            self._append_summary_lines(overflow)

    def _append_summary_lines(self, turns: list[ConversationTurn]) -> None:
        lines: list[str] = []
        for t in turns:
            snippet = t.content.replace("\n", " ").strip()[:100]
            if snippet:
                lines.append(f"{t.role}: {snippet}")
        if not lines:
            return
        combined = (self.summary + " | " if self.summary else "") + " | ".join(lines)
        # Keep rolling summary compact to avoid prompt bloat.
        self.summary = combined[-900:]

    def build_llm_context(
        self,
        *,
        max_recent_turns: int = 8,
        max_chars: int = 4000,
    ) -> list[LLMMessage]:
        """Build bounded context window: rolling summary + most recent turns only."""
        messages: list[LLMMessage] = []
        if len(self.turns) > max_recent_turns:
            older = self.turns[:-max_recent_turns]
            summary_parts = [self.summary] if self.summary else []
            for t in older:
                summary_parts.append(f"{t.role}: {t.content.replace(chr(10), ' ')[:80]}")
            compact_summary = " | ".join(p for p in summary_parts if p)[-800:]
            messages.append(
                LLMMessage(
                    role="system",
                    content=(
                        f"Conversation summary (older turns): {compact_summary}\n"
                        f"recipient_verified={self.recipient_verified}; "
                        f"state={self.state.value}; "
                        f"language={self.language}"
                    ),
                )
            )
        elif self.summary:
            messages.append(
                LLMMessage(
                    role="system",
                    content=(
                        f"Conversation summary: {self.summary}\n"
                        f"recipient_verified={self.recipient_verified}; "
                        f"state={self.state.value}; "
                        f"language={self.language}"
                    ),
                )
            )

        recent = self.turns[-max_recent_turns:]
        budget = max_chars
        selected: list[LLMMessage] = []
        for turn in reversed(recent):
            text = turn.content[:600]
            if budget - len(text) < 0 and selected:
                break
            selected.append(LLMMessage(role=turn.role, content=text))
            budget -= len(text)
        selected.reverse()
        messages.extend(selected)
        return messages

    def public_snapshot(self) -> dict[str, Any]:
        """Return safe session state for API responses (no hidden prompts or secrets)."""
        return {
            "session_id": self.session_id,
            "institute_id": self.institute_id,
            "timezone": self.timezone,
            "language": self.language,
            "state": self.state.value,
            "policy_version": self.policy.policy_version,
            "assistant_name": self.policy.assistant_name,
            "institute_name": self.policy.institute_name,
            "provider_override": self.provider_override,
            "model_override": self.model_override,
            "recipient_verified": self.recipient_verified,
            "current_intent": self.current_intent.value if self.current_intent else None,
            "pending_clarification": self.pending_clarification,
            "previous_questions": list(self.previous_questions),
            "summary": self.summary,
            "proposed_actions": [a.model_dump(mode="json") for a in self.proposed_actions],
            "tool_audits": [t.model_dump(mode="json") for t in self.tool_audits[-20:]],
            "turns": [t.model_dump(mode="json") for t in self.turns],
            "dispute_status": self.dispute_status,
            "human_escalation_required": self.human_escalation_required,
            "opted_out": self.opted_out,
            "usage": {
                "prompt_tokens": self.total_prompt_tokens,
                "completion_tokens": self.total_completion_tokens,
                "total_tokens": self.total_tokens,
                "estimated_cost_usd": round(self.estimated_cost_usd, 8),
                "cost_is_estimate": True,
                "sources": sorted(self.usage_sources),
            },
            "training_opt_out": self.training_opt_out,
            "execution_mode": "simulated",
            "created_at": self.created_at.isoformat(),
            "updated_at": self.updated_at.isoformat(),
        }


class TenantIsolatedConversationMemoryStore:
    """In-memory store strictly keyed and checked by (institute_id, session_id)."""

    def __init__(self) -> None:
        self._sessions: dict[str, ConversationSessionMemory] = {}

    def put(self, memory: ConversationSessionMemory) -> None:
        self._sessions[memory.session_id] = memory

    def get(
        self,
        session_id: str,
        *,
        institute_id: str,
        is_super_admin: bool = False,
    ) -> ConversationSessionMemory | None:
        memory = self._sessions.get(session_id)
        if memory is None:
            return None
        if not is_super_admin and memory.institute_id != institute_id:
            raise AuthorizationError(
                "CROSS_TENANT_ACCESS",
                "Cannot access a conversation belonging to another institute.",
            )
        return memory

    def delete(
        self,
        session_id: str,
        *,
        institute_id: str,
        is_super_admin: bool = False,
    ) -> bool:
        existing = self.get(
            session_id,
            institute_id=institute_id,
            is_super_admin=is_super_admin,
        )
        if existing is None:
            return False
        self._sessions.pop(session_id, None)
        return True
