"""Atomic Payment, Reconciliation, Receipt, Promise & Follow-Up Sync Engine (integer paise)."""

from __future__ import annotations

import asyncio
import secrets
from datetime import UTC, datetime

from app.core.exceptions import (
    AuthenticationError,
    AuthorizationError,
    ConflictError,
    InvalidTransitionError,
    NotFoundError,
    VoiceAIError,
)
from app.payments.models import (
    FollowUpSyncRecord,
    PaymentRequestRecord,
    PaymentState,
    PromiseRecord,
    ReceiptRecord,
    ReconciliationException,
    VerifiedTransactionRecord,
    can_transition_payment,
)
from app.payments.providers import (
    PaymentProvider,
    RazorpayTestProvider,
    SandboxPaymentProvider,
    verify_hmac_sha256_raw_body,
)


class PaymentReconciliationEngine:
    """Single-ledger-authoritative payment orchestrator with zero duplicate writes."""

    def __init__(self, *, webhook_secret: str | None = None) -> None:
        self._webhook_secret = webhook_secret
        self.providers: dict[str, PaymentProvider] = {
            "sandbox": SandboxPaymentProvider(),
            "razorpay_test": RazorpayTestProvider(webhook_secret=webhook_secret),
        }
        self._requests: dict[str, PaymentRequestRecord] = {}
        self._idempotency_index: dict[tuple[str, str], str] = {}
        self._transactions: dict[str, VerifiedTransactionRecord] = {}
        self._provider_txn_index: set[str] = set()
        self._receipts: dict[str, ReceiptRecord] = {}
        self._exceptions: list[ReconciliationException] = []
        self._promises: dict[str, PromiseRecord] = {}
        self._followup_events: list[FollowUpSyncRecord] = []
        self._seen_webhooks: set[str] = set()
        self._pending_reminder_jobs: dict[str, int] = {}
        self._lock = asyncio.Lock()

    def register_promise(self, promise: PromiseRecord) -> None:
        self._promises[promise.promise_id] = promise

    def register_pending_reminders(self, student_ref: str, count: int) -> None:
        self._pending_reminder_jobs[student_ref] = max(0, count)

    async def create_payment_request(
        self,
        *,
        institute_id: str,
        student_ref: str,
        authorized_payer_ref: str,
        verified_outstanding_paise: int,
        requested_amount_paise: int,
        currency: str = "INR",
        installment_refs: list[str] | None = None,
        provider: str = "sandbox",
        conversation_id: str | None = None,
        promise_id: str | None = None,
        followup_id: str | None = None,
        idempotency_key: str | None = None,
    ) -> PaymentRequestRecord:
        if currency.upper() != "INR":
            raise VoiceAIError(400, "UNSUPPORTED_CURRENCY", "Only INR currency is supported.")
        if verified_outstanding_paise <= 0:
            raise VoiceAIError(400, "NO_OUTSTANDING_FEE", "Student has no verified outstanding fee.")
        if requested_amount_paise <= 0:
            raise VoiceAIError(400, "INVALID_AMOUNT", "Requested payment amount must be positive.")
        if requested_amount_paise > verified_outstanding_paise:
            raise VoiceAIError(
                400,
                "OVERPAYMENT_BLOCKED",
                "Requested amount exceeds verified outstanding fee balance.",
            )
        if provider not in self.providers:
            raise VoiceAIError(400, "UNKNOWN_PAYMENT_PROVIDER", f"Unknown provider '{provider}'.")

        async with self._lock:
            if idempotency_key:
                existing_id = self._idempotency_index.get((institute_id, idempotency_key))
                if existing_id and existing_id in self._requests:
                    return self._requests[existing_id]

            request_id = f"PRQ_{secrets.token_hex(6).upper()}"
            now = datetime.now(UTC)
            record = PaymentRequestRecord(
                request_id=request_id,
                institute_id=institute_id,
                student_ref=student_ref,
                authorized_payer_ref=authorized_payer_ref,
                verified_outstanding_paise=verified_outstanding_paise,
                requested_amount_paise=requested_amount_paise,
                currency="INR",
                installment_refs=installment_refs or [],
                state=PaymentState.REVIEW_REQUIRED,
                provider=provider,
                conversation_id=conversation_id,
                promise_id=promise_id,
                followup_id=followup_id,
                idempotency_key=idempotency_key,
                is_sandbox=provider == "sandbox",
                created_at=now,
                updated_at=now,
            )
            self._requests[request_id] = record
            if idempotency_key:
                self._idempotency_index[(institute_id, idempotency_key)] = request_id
            return record

    async def approve_request(
        self,
        *,
        request_id: str,
        institute_id: str | None,
        is_super_admin: bool,
    ) -> PaymentRequestRecord:
        record = self.get_request(request_id, institute_id=institute_id, is_super_admin=is_super_admin)
        return await self._transition(record, PaymentState.APPROVED)

    async def create_link(
        self,
        *,
        request_id: str,
        institute_id: str | None,
        is_super_admin: bool,
    ) -> PaymentRequestRecord:
        record = self.get_request(request_id, institute_id=institute_id, is_super_admin=is_super_admin)
        if record.state == PaymentState.LINK_CREATED and record.payment_link_url:
            return record
        if record.state != PaymentState.APPROVED:
            raise InvalidTransitionError(
                f"Payment request must be APPROVED before link creation (current: {record.state.value})."
            )
        provider = self.providers[record.provider]
        link = await provider.create_payment_link(
            request_id=record.request_id,
            amount_paise=record.requested_amount_paise,
            currency=record.currency,
            description=f"CertiDesk fee request {record.request_id}",
        )
        async with self._lock:
            record.provider_link_id = link.link_id
            record.payment_link_url = link.short_url
            record.provider_status = "link_created"
            record.state = PaymentState.LINK_CREATED
            record.updated_at = datetime.now(UTC)
            return record

    async def cancel_request(
        self,
        *,
        request_id: str,
        institute_id: str | None,
        is_super_admin: bool,
    ) -> PaymentRequestRecord:
        record = self.get_request(request_id, institute_id=institute_id, is_super_admin=is_super_admin)
        return await self._transition(record, PaymentState.CANCELLED)

    async def process_verified_payment_webhook(
        self,
        *,
        raw_body: bytes,
        signature: str | None,
        event_id: str,
        request_id: str,
        provider_txn_ref: str,
        amount_paise: int,
        currency: str,
        payment_method: str = "sandbox_upi",
        provider: str = "sandbox",
    ) -> dict[str, object]:
        if not verify_hmac_sha256_raw_body(raw_body, signature, self._webhook_secret):
            raise AuthenticationError("INVALID_WEBHOOK_SIGNATURE", "Webhook signature verification failed.")

        async with self._lock:
            if event_id in self._seen_webhooks or provider_txn_ref in self._provider_txn_index:
                return {"status": "duplicate_ignored", "event_id": event_id, "provider_txn_ref": provider_txn_ref}

            record = self._requests.get(request_id)
            if record is None:
                exc = self._record_exception(
                    institute_id="unknown",
                    request_id=request_id,
                    provider_txn_ref=provider_txn_ref,
                    exception_type="unmatched_provider_payment",
                    detail="Webhook referenced an unknown payment request.",
                )
                return {"status": "reconciliation_required", "exception_id": exc.exception_id}

            if currency.upper() != record.currency:
                record.state = PaymentState.RECONCILIATION_REQUIRED
                exc = self._record_exception(
                    institute_id=record.institute_id,
                    request_id=request_id,
                    provider_txn_ref=provider_txn_ref,
                    exception_type="currency_mismatch",
                    detail=f"Expected {record.currency}, got {currency}.",
                )
                return {"status": "reconciliation_required", "exception_id": exc.exception_id}

            if amount_paise <= 0 or amount_paise > record.verified_outstanding_paise - record.paid_amount_paise:
                record.state = PaymentState.RECONCILIATION_REQUIRED
                exc = self._record_exception(
                    institute_id=record.institute_id,
                    request_id=request_id,
                    provider_txn_ref=provider_txn_ref,
                    exception_type="amount_mismatch",
                    detail=f"Received {amount_paise} paise against remaining {record.verified_outstanding_paise - record.paid_amount_paise} paise.",
                )
                return {"status": "reconciliation_required", "exception_id": exc.exception_id}

            # Mark event & txn atomically
            self._seen_webhooks.add(event_id)
            self._provider_txn_index.add(provider_txn_ref)

            now = datetime.now(UTC)
            txn_id = f"TXN_{secrets.token_hex(6).upper()}"
            receipt_id = f"RCPT_{secrets.token_hex(6).upper()}"

            record.paid_amount_paise += amount_paise
            remaining = max(0, record.verified_outstanding_paise - record.paid_amount_paise)
            record.state = PaymentState.PAID if remaining == 0 else PaymentState.PARTIALLY_PAID
            record.provider_status = "captured"
            record.updated_at = now

            txn = VerifiedTransactionRecord(
                transaction_id=txn_id,
                provider_txn_ref=provider_txn_ref,
                request_id=record.request_id,
                institute_id=record.institute_id,
                student_ref=record.student_ref,
                amount_paise=amount_paise,
                currency=record.currency,
                provider=provider,
                payment_method=payment_method,
                verified_at=now,
                receipt_id=receipt_id,
                is_sandbox=record.is_sandbox,
            )
            receipt = ReceiptRecord(
                receipt_id=receipt_id,
                transaction_id=txn_id,
                request_id=record.request_id,
                institute_id=record.institute_id,
                student_ref=record.student_ref,
                amount_paise=amount_paise,
                remaining_balance_paise=remaining,
                currency=record.currency,
                payment_method=payment_method,
                issued_at=now,
                is_sandbox=record.is_sandbox,
            )
            self._transactions[txn_id] = txn
            self._receipts[receipt_id] = receipt

            # Promise fulfillment (explicitly linked promise only — never guess!)
            if record.promise_id and record.promise_id in self._promises:
                promise = self._promises[record.promise_id]
                promise.fulfilled_amount_paise += amount_paise
                promise.status = (
                    "fulfilled"
                    if promise.fulfilled_amount_paise >= promise.promised_amount_paise
                    else "partially_fulfilled"
                )

            # Cancel obsolete pending reminders when balance is cleared
            cancelled_reminders = 0
            if remaining == 0:
                cancelled_reminders = self._pending_reminder_jobs.pop(record.student_ref, 0)

            self._followup_events.append(
                FollowUpSyncRecord(
                    event_id=f"FSY_{secrets.token_hex(5).upper()}",
                    institute_id=record.institute_id,
                    student_ref=record.student_ref,
                    request_id=record.request_id,
                    event_type="payment_verified_paid" if remaining == 0 else "payment_verified_partial",
                    cancelled_reminder_count=cancelled_reminders,
                    detail=f"Applied {amount_paise} paise; remaining {remaining} paise.",
                )
            )

            return {
                "status": "processed",
                "state": record.state.value,
                "transaction_id": txn_id,
                "receipt_id": receipt_id,
                "remaining_balance_paise": remaining,
                "cancelled_reminder_count": cancelled_reminders,
            }

    def get_request(
        self,
        request_id: str,
        *,
        institute_id: str | None,
        is_super_admin: bool,
    ) -> PaymentRequestRecord:
        record = self._requests.get(request_id)
        if record is None:
            raise NotFoundError("PAYMENT_REQUEST_NOT_FOUND", "Payment request not found.")
        if not is_super_admin and record.institute_id != institute_id:
            raise AuthorizationError(
                "CROSS_TENANT_ACCESS_DENIED",
                "Cannot access another institute's payment request.",
            )
        return record

    def summary_snapshot(
        self,
        *,
        institute_id: str | None,
        is_super_admin: bool,
    ) -> dict[str, object]:
        reqs = [
            r for r in self._requests.values() if is_super_admin or r.institute_id == institute_id
        ]
        txns = [
            t for t in self._transactions.values() if is_super_admin or t.institute_id == institute_id
        ]
        excs = [
            e for e in self._exceptions if is_super_admin or e.institute_id == institute_id
        ]
        return {
            "total_requested_paise": sum(r.requested_amount_paise for r in reqs),
            "total_paid_paise": sum(t.amount_paise for t in txns),
            "pending_requests": sum(
                1 for r in reqs if r.state in {PaymentState.REVIEW_REQUIRED, PaymentState.APPROVED, PaymentState.LINK_CREATED, PaymentState.PENDING}
            ),
            "partially_paid_requests": sum(1 for r in reqs if r.state == PaymentState.PARTIALLY_PAID),
            "paid_requests": sum(1 for r in reqs if r.state == PaymentState.PAID),
            "reconciliation_exceptions": sum(1 for e in excs if not e.resolved),
            "receipts_issued": len(
                [rc for rc in self._receipts.values() if is_super_admin or rc.institute_id == institute_id]
            ),
            "requests": [r.model_dump(mode="json") for r in reqs],
            "exceptions": [e.model_dump(mode="json") for e in excs],
        }

    def list_receipts(
        self,
        *,
        institute_id: str | None,
        is_super_admin: bool,
    ) -> list[ReceiptRecord]:
        return [
            rc for rc in self._receipts.values() if is_super_admin or rc.institute_id == institute_id
        ]

    async def _transition(
        self,
        record: PaymentRequestRecord,
        target: PaymentState,
    ) -> PaymentRequestRecord:
        async with self._lock:
            if not can_transition_payment(record.state, target):
                raise InvalidTransitionError(
                    f"Cannot transition payment request from {record.state.value} to {target.value}."
                )
            record.state = target
            record.updated_at = datetime.now(UTC)
            return record

    def _record_exception(
        self,
        *,
        institute_id: str,
        request_id: str | None,
        provider_txn_ref: str | None,
        exception_type: str,
        detail: str,
    ) -> ReconciliationException:
        exc = ReconciliationException(
            exception_id=f"REC_{secrets.token_hex(5).upper()}",
            institute_id=institute_id,
            request_id=request_id,
            provider_txn_ref=provider_txn_ref,
            exception_type=exception_type,
            detail=detail,
        )
        self._exceptions.append(exc)
        return exc
