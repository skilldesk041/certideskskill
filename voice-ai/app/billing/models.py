"""Integer-paise billing accounts, immutable pricing versions, ledger, and reservation models."""

from __future__ import annotations

from datetime import UTC, datetime
from enum import StrEnum

from pydantic import BaseModel, Field


class BillingLifecycleState(StrEnum):
    TRIAL = "TRIAL"
    ACTIVE = "ACTIVE"
    PAYMENT_PENDING = "PAYMENT_PENDING"
    PAST_DUE = "PAST_DUE"
    EXPIRED = "EXPIRED"
    SUSPENDED = "SUSPENDED"
    CANCELLED = "CANCELLED"


class CreditTransactionType(StrEnum):
    TRIAL_ALLOCATION = "trial_allocation"
    ALLOWANCE_ALLOCATION = "allowance_allocation"
    TEST_PURCHASE = "test_purchase"
    RESERVATION = "reservation"
    SETTLEMENT = "settlement"
    RELEASE = "release"
    ADJUSTMENT = "adjustment"
    EXPIRATION = "expiration"
    TEST_REFUND = "test_refund"


class PricingVersion(BaseModel):
    version_id: str
    label: str
    status: str = "draft"  # draft | published | archived
    currency: str = "INR"
    tax_rate_bps: int = Field(default=0, ge=0, le=5000)
    stt_paise_per_minute: int = Field(default=0, ge=0)
    llm_paise_per_1k_tokens: int = Field(default=0, ge=0)
    tts_paise_per_1k_chars: int = Field(default=0, ge=0)
    telephony_paise_per_minute: int = Field(default=0, ge=0)
    is_estimate: bool = True
    created_at: datetime = Field(default_factory=lambda: datetime.now(UTC))


class AIBillingAccount(BaseModel):
    account_id: str
    institute_id: str
    subscription_plan_ref: str = "existing_free_plan"
    ai_addon_enabled: bool = False
    state: BillingLifecycleState = BillingLifecycleState.TRIAL
    currency: str = "INR"
    pricing_version: str = "v1-sandbox"
    available_credits_paise: int = Field(default=0, ge=0)
    reserved_credits_paise: int = Field(default=0, ge=0)
    consumed_daily_paise: int = Field(default=0, ge=0)
    consumed_monthly_paise: int = Field(default=0, ge=0)
    daily_budget_paise: int = Field(default=10000, ge=0)
    monthly_budget_paise: int = Field(default=100000, ge=0)
    max_concurrent_sessions: int = Field(default=2, ge=1)
    is_sandbox: bool = True
    updated_at: datetime = Field(default_factory=lambda: datetime.now(UTC))


class CreditReservation(BaseModel):
    reservation_id: str
    institute_id: str
    session_id: str
    estimated_paise: int = Field(gt=0)
    settled_paise: int = Field(default=0, ge=0)
    released_paise: int = Field(default=0, ge=0)
    status: str = "reserved"  # reserved | settled | released | expired
    pricing_version: str
    idempotency_key: str | None = None
    created_at: datetime = Field(default_factory=lambda: datetime.now(UTC))


class CreditLedgerEntry(BaseModel):
    entry_id: str
    institute_id: str
    tx_type: CreditTransactionType
    amount_paise: int
    balance_after_paise: int
    reference_id: str
    pricing_version: str
    actor_uid: str
    idempotency_key: str | None = None
    note: str = ""
    created_at: datetime = Field(default_factory=lambda: datetime.now(UTC))


class BillingInvoice(BaseModel):
    invoice_id: str
    institute_id: str
    description: str
    taxable_amount_paise: int = Field(ge=0)
    tax_rate_bps: int = Field(ge=0)
    tax_amount_paise: int = Field(ge=0)
    total_amount_paise: int = Field(ge=0)
    currency: str = "INR"
    status: str = "sandbox_issued"
    is_sandbox: bool = True
    created_at: datetime = Field(default_factory=lambda: datetime.now(UTC))
