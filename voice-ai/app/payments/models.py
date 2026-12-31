"""Payment lifecycle state machine (16 states), integer-paise schemas, and reconciliation models."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from enum import StrEnum

from pydantic import BaseModel, Field


class PaymentState(StrEnum):
    DRAFT = "DRAFT"
    VALIDATING = "VALIDATING"
    REVIEW_REQUIRED = "REVIEW_REQUIRED"
    APPROVED = "APPROVED"
    LINK_CREATED = "LINK_CREATED"
    PENDING = "PENDING"
    PROCESSING = "PROCESSING"
    PARTIALLY_PAID = "PARTIALLY_PAID"
    PAID = "PAID"
    FAILED = "FAILED"
    EXPIRED = "EXPIRED"
    CANCELLED = "CANCELLED"
    REFUND_PENDING = "REFUND_PENDING"
    PARTIALLY_REFUNDED = "PARTIALLY_REFUNDED"
    REFUNDED = "REFUNDED"
    RECONCILIATION_REQUIRED = "RECONCILIATION_REQUIRED"


ALLOWED_PAYMENT_TRANSITIONS: dict[PaymentState, frozenset[PaymentState]] = {
    PaymentState.DRAFT: frozenset({PaymentState.VALIDATING, PaymentState.CANCELLED}),
    PaymentState.VALIDATING: frozenset(
        {PaymentState.REVIEW_REQUIRED, PaymentState.APPROVED, PaymentState.FAILED, PaymentState.CANCELLED}
    ),
    PaymentState.REVIEW_REQUIRED: frozenset({PaymentState.APPROVED, PaymentState.CANCELLED}),
    PaymentState.APPROVED: frozenset({PaymentState.LINK_CREATED, PaymentState.CANCELLED}),
    PaymentState.LINK_CREATED: frozenset(
        {
            PaymentState.PENDING,
            PaymentState.PROCESSING,
            PaymentState.PARTIALLY_PAID,
            PaymentState.PAID,
            PaymentState.FAILED,
            PaymentState.EXPIRED,
            PaymentState.CANCELLED,
            PaymentState.RECONCILIATION_REQUIRED,
        }
    ),
    PaymentState.PENDING: frozenset(
        {
            PaymentState.PROCESSING,
            PaymentState.PARTIALLY_PAID,
            PaymentState.PAID,
            PaymentState.FAILED,
            PaymentState.EXPIRED,
            PaymentState.CANCELLED,
            PaymentState.RECONCILIATION_REQUIRED,
        }
    ),
    PaymentState.PROCESSING: frozenset(
        {
            PaymentState.PARTIALLY_PAID,
            PaymentState.PAID,
            PaymentState.FAILED,
            PaymentState.RECONCILIATION_REQUIRED,
        }
    ),
    PaymentState.PARTIALLY_PAID: frozenset(
        {
            PaymentState.PAID,
            PaymentState.REFUND_PENDING,
            PaymentState.PARTIALLY_REFUNDED,
            PaymentState.RECONCILIATION_REQUIRED,
        }
    ),
    PaymentState.PAID: frozenset(
        {
            PaymentState.REFUND_PENDING,
            PaymentState.PARTIALLY_REFUNDED,
            PaymentState.REFUNDED,
            PaymentState.RECONCILIATION_REQUIRED,
        }
    ),
    PaymentState.FAILED: frozenset({PaymentState.REVIEW_REQUIRED, PaymentState.CANCELLED}),
    PaymentState.EXPIRED: frozenset(),
    PaymentState.CANCELLED: frozenset(),
    PaymentState.REFUND_PENDING: frozenset(
        {PaymentState.PARTIALLY_REFUNDED, PaymentState.REFUNDED, PaymentState.RECONCILIATION_REQUIRED}
    ),
    PaymentState.PARTIALLY_REFUNDED: frozenset(
        {PaymentState.REFUNDED, PaymentState.RECONCILIATION_REQUIRED}
    ),
    PaymentState.REFUNDED: frozenset(),
    PaymentState.RECONCILIATION_REQUIRED: frozenset(
        {PaymentState.PARTIALLY_PAID, PaymentState.PAID, PaymentState.REFUNDED, PaymentState.CANCELLED}
    ),
}


def can_transition_payment(current: PaymentState, target: PaymentState) -> bool:
    return target in ALLOWED_PAYMENT_TRANSITIONS[current]


class PaymentRequestRecord(BaseModel):
    request_id: str
    institute_id: str
    student_ref: str
    authorized_payer_ref: str
    verified_outstanding_paise: int = Field(ge=0)
    requested_amount_paise: int = Field(gt=0)
    paid_amount_paise: int = Field(default=0, ge=0)
    refunded_amount_paise: int = Field(default=0, ge=0)
    currency: str = "INR"
    installment_refs: list[str] = Field(default_factory=list)
    state: PaymentState = PaymentState.DRAFT
    provider: str = "sandbox"
    provider_status: str = "none"
    provider_link_id: str | None = None
    payment_link_url: str | None = None
    conversation_id: str | None = None
    promise_id: str | None = None
    followup_id: str | None = None
    idempotency_key: str | None = None
    is_sandbox: bool = True
    created_at: datetime = Field(default_factory=lambda: datetime.now(UTC))
    expires_at: datetime = Field(default_factory=lambda: datetime.now(UTC) + timedelta(hours=24))
    updated_at: datetime = Field(default_factory=lambda: datetime.now(UTC))


class VerifiedTransactionRecord(BaseModel):
    transaction_id: str
    provider_txn_ref: str
    request_id: str
    institute_id: str
    student_ref: str
    amount_paise: int = Field(gt=0)
    currency: str = "INR"
    provider: str
    payment_method: str = "sandbox_upi"
    verified_at: datetime = Field(default_factory=lambda: datetime.now(UTC))
    receipt_id: str | None = None
    is_sandbox: bool = True


class ReceiptRecord(BaseModel):
    receipt_id: str
    transaction_id: str
    request_id: str
    institute_id: str
    student_ref: str
    amount_paise: int = Field(gt=0)
    remaining_balance_paise: int = Field(ge=0)
    currency: str = "INR"
    payment_method: str
    issued_at: datetime = Field(default_factory=lambda: datetime.now(UTC))
    is_sandbox: bool = True


class ReconciliationException(BaseModel):
    exception_id: str
    institute_id: str
    request_id: str | None = None
    provider_txn_ref: str | None = None
    exception_type: str
    detail: str
    resolved: bool = False
    created_at: datetime = Field(default_factory=lambda: datetime.now(UTC))


class PromiseRecord(BaseModel):
    promise_id: str
    institute_id: str
    student_ref: str
    promised_amount_paise: int = Field(gt=0)
    fulfilled_amount_paise: int = Field(default=0, ge=0)
    status: str = "open"  # open | partially_fulfilled | fulfilled


class FollowUpSyncRecord(BaseModel):
    event_id: str
    institute_id: str
    student_ref: str
    request_id: str
    event_type: str
    cancelled_reminder_count: int = 0
    detail: str
    created_at: datetime = Field(default_factory=lambda: datetime.now(UTC))
