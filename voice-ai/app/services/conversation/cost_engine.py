"""Cost optimization guardrails, budget enforcement, and institute usage tracking."""

from __future__ import annotations

from datetime import UTC, datetime

from app.core.exceptions import VoiceAIError
from app.models.conversation import IntentType

# Intents handled deterministically at zero LLM token cost.
DETERMINISTIC_FAST_PATH_INTENTS: frozenset[IntentType] = frozenset(
    {
        IntentType.GREETING,
        IntentType.OPT_OUT_REQUEST,
        IntentType.WRONG_NUMBER,
        IntentType.CONVERSATION_ENDING,
    }
)


class UsageLimitExceededError(VoiceAIError):
    def __init__(self, code: str, message: str) -> None:
        super().__init__(429, code, message)


class CostOptimizationEngine:
    """Tracks per-session and per-institute daily estimated cost with strict hard stops."""

    def __init__(
        self,
        *,
        max_session_tokens: int = 6000,
        max_session_budget_usd: float = 0.05,
        institute_daily_budget_usd: float = 1.0,
    ) -> None:
        self._max_session_tokens = max_session_tokens
        self._max_session_budget_usd = max_session_budget_usd
        self._institute_daily_budget_usd = institute_daily_budget_usd
        # key: (institute_id, YYYY-MM-DD) -> estimated USD spent
        self._institute_daily_spend: dict[tuple[str, str], float] = {}

    def can_use_fast_path(self, intent: IntentType) -> bool:
        return intent in DETERMINISTIC_FAST_PATH_INTENTS

    def check_paid_budget(
        self,
        *,
        institute_id: str,
        session_tokens: int,
        session_cost_usd: float,
        is_paid_provider: bool,
    ) -> None:
        if session_tokens >= self._max_session_tokens:
            raise UsageLimitExceededError(
                "SESSION_TOKEN_LIMIT_REACHED",
                "Session token limit reached. Paid LLM processing stopped.",
            )
        if not is_paid_provider:
            return
        if session_cost_usd >= self._max_session_budget_usd:
            raise UsageLimitExceededError(
                "SESSION_BUDGET_LIMIT_REACHED",
                "Session estimated budget limit reached. Paid LLM processing stopped.",
            )
        today_key = (institute_id, datetime.now(UTC).date().isoformat())
        spent_today = self._institute_daily_spend.get(today_key, 0.0)
        if spent_today >= self._institute_daily_budget_usd:
            raise UsageLimitExceededError(
                "INSTITUTE_DAILY_BUDGET_REACHED",
                "Institute daily estimated budget limit reached. Paid LLM processing stopped.",
            )

    def record_cost(self, institute_id: str, estimated_cost_usd: float) -> None:
        if estimated_cost_usd <= 0:
            return
        today_key = (institute_id, datetime.now(UTC).date().isoformat())
        self._institute_daily_spend[today_key] = (
            self._institute_daily_spend.get(today_key, 0.0) + estimated_cost_usd
        )

    def get_institute_daily_spend(self, institute_id: str) -> float:
        today_key = (institute_id, datetime.now(UTC).date().isoformat())
        return round(self._institute_daily_spend.get(today_key, 0.0), 8)
