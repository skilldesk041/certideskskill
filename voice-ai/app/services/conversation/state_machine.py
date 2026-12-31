"""Validated conversation state machine enforcing verification and safety invariants."""

from __future__ import annotations

from app.core.exceptions import InvalidTransitionError
from app.models.conversation import ConversationState

TERMINAL_CONVERSATION_STATES: frozenset[ConversationState] = frozenset(
    {
        ConversationState.OPTED_OUT,
        ConversationState.COMPLETED,
        ConversationState.FAILED,
        ConversationState.CANCELLED,
    }
)

FEE_DISCLOSURE_STATES: frozenset[ConversationState] = frozenset(
    {
        ConversationState.FEE_DISCUSSION,
        ConversationState.ACTION_PROPOSED,
        ConversationState.ACTION_CONFIRMATION,
    }
)

ALLOWED_CONVERSATION_TRANSITIONS: dict[ConversationState, frozenset[ConversationState]] = {
    ConversationState.INITIALIZED: frozenset(
        {
            ConversationState.GREETING,
            ConversationState.RECIPIENT_VERIFICATION,
            ConversationState.HUMAN_ESCALATION,
            ConversationState.OPTED_OUT,
            ConversationState.COMPLETED,
            ConversationState.FAILED,
            ConversationState.CANCELLED,
        }
    ),
    ConversationState.GREETING: frozenset(
        {
            ConversationState.RECIPIENT_VERIFICATION,
            ConversationState.INTENT_DISCOVERY,
            ConversationState.CLARIFICATION_REQUIRED,
            ConversationState.HUMAN_ESCALATION,
            ConversationState.OPTED_OUT,
            ConversationState.COMPLETED,
            ConversationState.FAILED,
            ConversationState.CANCELLED,
        }
    ),
    ConversationState.RECIPIENT_VERIFICATION: frozenset(
        {
            ConversationState.INTENT_DISCOVERY,
            ConversationState.FEE_DISCUSSION,
            ConversationState.CLARIFICATION_REQUIRED,
            ConversationState.HUMAN_ESCALATION,
            ConversationState.OPTED_OUT,
            ConversationState.COMPLETED,
            ConversationState.FAILED,
            ConversationState.CANCELLED,
        }
    ),
    ConversationState.INTENT_DISCOVERY: frozenset(
        {
            ConversationState.RECIPIENT_VERIFICATION,
            ConversationState.FEE_DISCUSSION,
            ConversationState.CLARIFICATION_REQUIRED,
            ConversationState.ACTION_PROPOSED,
            ConversationState.HUMAN_ESCALATION,
            ConversationState.OPTED_OUT,
            ConversationState.COMPLETED,
            ConversationState.FAILED,
            ConversationState.CANCELLED,
        }
    ),
    ConversationState.FEE_DISCUSSION: frozenset(
        {
            ConversationState.INTENT_DISCOVERY,
            ConversationState.CLARIFICATION_REQUIRED,
            ConversationState.ACTION_PROPOSED,
            ConversationState.ACTION_CONFIRMATION,
            ConversationState.HUMAN_ESCALATION,
            ConversationState.OPTED_OUT,
            ConversationState.COMPLETED,
            ConversationState.FAILED,
            ConversationState.CANCELLED,
        }
    ),
    ConversationState.CLARIFICATION_REQUIRED: frozenset(
        {
            ConversationState.RECIPIENT_VERIFICATION,
            ConversationState.INTENT_DISCOVERY,
            ConversationState.FEE_DISCUSSION,
            ConversationState.ACTION_PROPOSED,
            ConversationState.ACTION_CONFIRMATION,
            ConversationState.HUMAN_ESCALATION,
            ConversationState.OPTED_OUT,
            ConversationState.COMPLETED,
            ConversationState.FAILED,
            ConversationState.CANCELLED,
        }
    ),
    ConversationState.ACTION_PROPOSED: frozenset(
        {
            ConversationState.ACTION_CONFIRMATION,
            ConversationState.CLARIFICATION_REQUIRED,
            ConversationState.FEE_DISCUSSION,
            ConversationState.HUMAN_ESCALATION,
            ConversationState.OPTED_OUT,
            ConversationState.COMPLETED,
            ConversationState.FAILED,
            ConversationState.CANCELLED,
        }
    ),
    ConversationState.ACTION_CONFIRMATION: frozenset(
        {
            ConversationState.FEE_DISCUSSION,
            ConversationState.INTENT_DISCOVERY,
            ConversationState.CLARIFICATION_REQUIRED,
            ConversationState.HUMAN_ESCALATION,
            ConversationState.OPTED_OUT,
            ConversationState.COMPLETED,
            ConversationState.FAILED,
            ConversationState.CANCELLED,
        }
    ),
    ConversationState.HUMAN_ESCALATION: frozenset(
        {
            ConversationState.OPTED_OUT,
            ConversationState.COMPLETED,
            ConversationState.FAILED,
            ConversationState.CANCELLED,
        }
    ),
    ConversationState.OPTED_OUT: frozenset(),
    ConversationState.COMPLETED: frozenset(),
    ConversationState.FAILED: frozenset(),
    ConversationState.CANCELLED: frozenset(),
}


def can_transition_conversation(
    current: ConversationState,
    target: ConversationState,
    *,
    recipient_verified: bool = False,
) -> bool:
    if current == target:
        return True
    if target not in ALLOWED_CONVERSATION_TRANSITIONS[current]:
        return False
    # Hard privacy invariant: no fee discussion before recipient verification.
    if target == ConversationState.FEE_DISCUSSION and not recipient_verified:
        return False
    return True


def transition_conversation(
    current: ConversationState,
    target: ConversationState,
    *,
    recipient_verified: bool = False,
) -> ConversationState:
    if current == target:
        return current
    if target == ConversationState.FEE_DISCUSSION and not recipient_verified:
        raise InvalidTransitionError(
            "Cannot enter FEE_DISCUSSION before recipient verification.",
            details={"from": current.value, "to": target.value},
        )
    if target not in ALLOWED_CONVERSATION_TRANSITIONS[current]:
        raise InvalidTransitionError(
            f"Conversation transition {current.value} -> {target.value} is not allowed.",
            details={"from": current.value, "to": target.value},
        )
    return target
