"""Atomic Multi-Tenant AI Billing Engine with reservations, append-only ledger, and budgets."""

from __future__ import annotations

import asyncio
import secrets
from datetime import UTC, datetime

from app.billing.models import (
    AIBillingAccount,
    BillingInvoice,
    BillingLifecycleState,
    CreditLedgerEntry,
    CreditReservation,
    CreditTransactionType,
    PricingVersion,
)
from app.core.exceptions import AuthorizationError, ConflictError, NotFoundError, VoiceAIError


class MultiTenantBillingEngine:
    """Enforces tenant isolation, integer-paise math, atomic reservations, and hard budgets."""

    def __init__(self) -> None:
        self._accounts: dict[str, AIBillingAccount] = {}
        self._reservations: dict[str, CreditReservation] = {}
        self._reservation_idem: dict[tuple[str, str], str] = {}
        self._ledger: list[CreditLedgerEntry] = []
        self._invoices: list[BillingInvoice] = []
        self._pricing_versions: dict[str, PricingVersion] = {
            "v1-sandbox": PricingVersion(
                version_id="v1-sandbox",
                label="Phase 11 Sandbox Pricing (Estimates Only)",
                status="published",
                tax_rate_bps=0,
                stt_paise_per_minute=0,
                llm_paise_per_1k_tokens=0,
                tts_paise_per_1k_chars=0,
                telephony_paise_per_minute=0,
                is_estimate=True,
            )
        }
        self._lock = asyncio.Lock()

    async def get_or_create_account(
        self,
        institute_id: str,
        *,
        initial_credits_paise: int = 0,
        actor_uid: str = "system",
        ai_addon_enabled: bool = True,
        daily_budget_paise: int = 10000,
        monthly_budget_paise: int = 100000,
    ) -> AIBillingAccount:
        async with self._lock:
            if institute_id in self._accounts:
                return self._accounts[institute_id]
            acc = AIBillingAccount(
                account_id=f"BA_{secrets.token_hex(5).upper()}",
                institute_id=institute_id,
                ai_addon_enabled=ai_addon_enabled,
                available_credits_paise=max(0, initial_credits_paise),
                daily_budget_paise=daily_budget_paise,
                monthly_budget_paise=monthly_budget_paise,
            )
            self._accounts[institute_id] = acc
            if initial_credits_paise > 0:
                self._append_ledger(
                    institute_id=institute_id,
                    tx_type=CreditTransactionType.TRIAL_ALLOCATION,
                    amount_paise=initial_credits_paise,
                    balance_after_paise=acc.available_credits_paise,
                    reference_id=acc.account_id,
                    pricing_version=acc.pricing_version,
                    actor_uid=actor_uid,
                    note="Initial sandbox allowance allocation.",
                )
            return acc

    def get_account(
        self,
        institute_id: str,
        *,
        caller_institute_id: str | None,
        is_super_admin: bool,
    ) -> AIBillingAccount:
        if not is_super_admin and caller_institute_id != institute_id:
            raise AuthorizationError(
                "CROSS_TENANT_ACCESS_DENIED",
                "Cannot access another institute's AI billing account.",
            )
        acc = self._accounts.get(institute_id)
        if acc is None:
            raise NotFoundError("BILLING_ACCOUNT_NOT_FOUND", "AI billing account not found.")
        return acc

    async def reserve_credits(
        self,
        *,
        institute_id: str,
        session_id: str,
        estimated_paise: int,
        actor_uid: str,
        idempotency_key: str | None = None,
    ) -> CreditReservation:
        if estimated_paise <= 0:
            raise VoiceAIError(400, "INVALID_RESERVATION", "Reservation amount must be positive.")

        async with self._lock:
            if idempotency_key:
                existing_id = self._reservation_idem.get((institute_id, idempotency_key))
                if existing_id and existing_id in self._reservations:
                    return self._reservations[existing_id]

            acc = self._accounts.get(institute_id)
            if acc is None:
                raise NotFoundError("BILLING_ACCOUNT_NOT_FOUND", "AI billing account not found.")
            if not acc.ai_addon_enabled or acc.state in {
                BillingLifecycleState.EXPIRED,
                BillingLifecycleState.SUSPENDED,
                BillingLifecycleState.CANCELLED,
            }:
                raise AuthorizationError(
                    "AI_ENTITLEMENT_INACTIVE",
                    f"AI billing account is not active (state={acc.state.value}).",
                )
            if acc.consumed_daily_paise + acc.reserved_credits_paise + estimated_paise > acc.daily_budget_paise:
                raise ConflictError("DAILY_BUDGET_EXCEEDED", "Institute daily AI budget exceeded.")
            if acc.consumed_monthly_paise + acc.reserved_credits_paise + estimated_paise > acc.monthly_budget_paise:
                raise ConflictError("MONTHLY_BUDGET_EXCEEDED", "Institute monthly AI budget exceeded.")
            if acc.available_credits_paise < estimated_paise:
                raise ConflictError(
                    "INSUFFICIENT_SERVICE_CREDITS",
                    "Insufficient available AI service credits for reservation.",
                )

            acc.available_credits_paise -= estimated_paise
            acc.reserved_credits_paise += estimated_paise
            acc.updated_at = datetime.now(UTC)

            res = CreditReservation(
                reservation_id=f"RES_{secrets.token_hex(5).upper()}",
                institute_id=institute_id,
                session_id=session_id,
                estimated_paise=estimated_paise,
                pricing_version=acc.pricing_version,
                idempotency_key=idempotency_key,
            )
            self._reservations[res.reservation_id] = res
            if idempotency_key:
                self._reservation_idem[(institute_id, idempotency_key)] = res.reservation_id

            self._append_ledger(
                institute_id=institute_id,
                tx_type=CreditTransactionType.RESERVATION,
                amount_paise=-estimated_paise,
                balance_after_paise=acc.available_credits_paise,
                reference_id=res.reservation_id,
                pricing_version=acc.pricing_version,
                actor_uid=actor_uid,
                idempotency_key=idempotency_key,
                note=f"Reserved for session {session_id}.",
            )
            return res

    async def settle_reservation(
        self,
        *,
        reservation_id: str,
        actual_paise: int,
        actor_uid: str,
    ) -> CreditReservation:
        if actual_paise < 0:
            raise VoiceAIError(400, "INVALID_SETTLEMENT", "Actual usage cannot be negative.")
        async with self._lock:
            res = self._reservations.get(reservation_id)
            if res is None:
                raise NotFoundError("RESERVATION_NOT_FOUND", "Reservation not found.")
            if res.status != "reserved":
                return res  # Idempotent settlement

            acc = self._accounts[res.institute_id]
            charged = min(actual_paise, res.estimated_paise)
            released = res.estimated_paise - charged

            acc.reserved_credits_paise = max(0, acc.reserved_credits_paise - res.estimated_paise)
            acc.available_credits_paise += released
            acc.consumed_daily_paise += charged
            acc.consumed_monthly_paise += charged
            acc.updated_at = datetime.now(UTC)

            res.settled_paise = charged
            res.released_paise = released
            res.status = "settled"

            self._append_ledger(
                institute_id=res.institute_id,
                tx_type=CreditTransactionType.SETTLEMENT,
                amount_paise=-charged,
                balance_after_paise=acc.available_credits_paise,
                reference_id=res.reservation_id,
                pricing_version=res.pricing_version,
                actor_uid=actor_uid,
                note=f"Settled {charged} paise; released {released} paise.",
            )
            return res

    async def release_reservation(
        self,
        *,
        reservation_id: str,
        actor_uid: str,
    ) -> CreditReservation:
        return await self.settle_reservation(
            reservation_id=reservation_id,
            actual_paise=0,
            actor_uid=actor_uid,
        )

    def publish_pricing_version(self, version: PricingVersion) -> PricingVersion:
        if version.version_id in self._pricing_versions and (
            self._pricing_versions[version.version_id].status == "published"
        ):
            raise ConflictError(
                "PRICING_VERSION_IMMUTABLE",
                "Published pricing versions are immutable. Create a new version instead.",
            )
        published = version.model_copy(update={"status": "published"})
        self._pricing_versions[published.version_id] = published
        return published

    def list_pricing_versions(self) -> list[PricingVersion]:
        return list(self._pricing_versions.values())

    def issue_sandbox_invoice(
        self,
        *,
        institute_id: str,
        description: str,
        taxable_amount_paise: int,
        tax_rate_bps: int = 0,
    ) -> BillingInvoice:
        if taxable_amount_paise < 0 or tax_rate_bps < 0:
            raise VoiceAIError(400, "INVALID_INVOICE_AMOUNT", "Amounts cannot be negative.")
        tax_paise = round((taxable_amount_paise * tax_rate_bps) / 10000)
        invoice = BillingInvoice(
            invoice_id=f"INV_SBX_{secrets.token_hex(5).upper()}",
            institute_id=institute_id,
            description=description.strip(),
            taxable_amount_paise=taxable_amount_paise,
            tax_rate_bps=tax_rate_bps,
            tax_amount_paise=tax_paise,
            total_amount_paise=taxable_amount_paise + tax_paise,
            currency="INR",
            status="sandbox_issued",
            is_sandbox=True,
        )
        self._invoices.append(invoice)
        return invoice

    def list_invoices(
        self, *, institute_id: str | None, is_super_admin: bool
    ) -> list[BillingInvoice]:
        return [
            inv for inv in self._invoices if is_super_admin or inv.institute_id == institute_id
        ]

    def list_ledger(
        self, *, institute_id: str | None, is_super_admin: bool
    ) -> list[CreditLedgerEntry]:
        return [
            e for e in self._ledger if is_super_admin or e.institute_id == institute_id
        ]

    def profitability_snapshot(self) -> dict[str, object]:
        total_available = sum(a.available_credits_paise for a in self._accounts.values())
        total_reserved = sum(a.reserved_credits_paise for a in self._accounts.values())
        total_settled = sum(a.consumed_monthly_paise for a in self._accounts.values())
        return {
            "accounts_count": len(self._accounts),
            "unsettled_prepaid_credits_paise": total_available,
            "reserved_credits_paise": total_reserved,
            "settled_usage_paise": total_settled,
            "invoices_count": len(self._invoices),
            "currency": "INR",
            "note": "Prepaid credits are separated from earned/settled usage. Sandbox estimates only.",
        }

    def _append_ledger(
        self,
        *,
        institute_id: str,
        tx_type: CreditTransactionType,
        amount_paise: int,
        balance_after_paise: int,
        reference_id: str,
        pricing_version: str,
        actor_uid: str,
        idempotency_key: str | None = None,
        note: str = "",
    ) -> None:
        self._ledger.append(
            CreditLedgerEntry(
                entry_id=f"CLG_{secrets.token_hex(5).upper()}",
                institute_id=institute_id,
                tx_type=tx_type,
                amount_paise=amount_paise,
                balance_after_paise=balance_after_paise,
                reference_id=reference_id,
                pricing_version=pricing_version,
                actor_uid=actor_uid,
                idempotency_key=idempotency_key,
                note=note,
            )
        )
