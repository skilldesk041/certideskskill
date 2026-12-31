"""Centralized Telephony Gateway managing calls, webhooks, kill switches, and metering."""

from __future__ import annotations

import asyncio
import secrets
from datetime import UTC, datetime
from typing import Any

from app.core.config import Settings
from app.core.exceptions import AuthorizationError, ConflictError, InvalidTransitionError, NotFoundError
from app.telephony.auth_gateway import PreCallAuthorizationGateway
from app.telephony.models import (
    ACTIVE_CALL_STATES,
    TERMINAL_CALL_STATES,
    CallEligibilityInput,
    CallEligibilityResult,
    CallRecord,
    CallState,
    ComplianceItem,
    build_default_compliance_checklist,
    can_transition_call,
    mask_contact,
)
from app.telephony.providers import (
    ExternalTelephonyAdapter,
    SandboxTelephonyProvider,
)
from app.telephony.webhooks import WebhookSecurityVerifier


class TelephonyGateway:
    """Tenant-isolated, sandbox-first gateway with server-side kill switches & audit hooks."""

    def __init__(self, settings: Settings) -> None:
        self._settings = settings
        self.auth_gateway = PreCallAuthorizationGateway(
            global_outbound_enabled=settings.voice_ai_outbound_calling_enabled,
            global_kill_switch_active=False,
        )
        self.webhook_verifier = WebhookSecurityVerifier()
        self.compliance_checklist: list[ComplianceItem] = build_default_compliance_checklist()
        self.providers: dict[str, SandboxTelephonyProvider | ExternalTelephonyAdapter] = {
            "sandbox": SandboxTelephonyProvider(),
            "exotel": ExternalTelephonyAdapter(
                name="exotel",
                credentials_configured=bool(settings.exotel_api_key and settings.exotel_sid),
                webhook_configured=bool(settings.telephony_webhook_secret),
                outbound_enabled=settings.voice_ai_outbound_calling_enabled,
            ),
            "knowlarity": ExternalTelephonyAdapter(
                name="knowlarity",
                credentials_configured=bool(settings.knowlarity_api_key),
                webhook_configured=bool(settings.telephony_webhook_secret),
                outbound_enabled=settings.voice_ai_outbound_calling_enabled,
            ),
            "twilio": ExternalTelephonyAdapter(
                name="twilio",
                credentials_configured=bool(settings.twilio_account_sid and settings.twilio_auth_token),
                webhook_configured=bool(settings.telephony_webhook_secret),
                outbound_enabled=settings.voice_ai_outbound_calling_enabled,
            ),
        }
        self._calls: dict[str, CallRecord] = {}
        self._idempotency_index: dict[tuple[str, str], str] = {}
        self._lock = asyncio.Lock()
        self.webhook_events_processed = 0
        self.emergency_stops_triggered = 0

    def preview_eligibility(self, req: CallEligibilityInput) -> CallEligibilityResult:
        return self.auth_gateway.evaluate(req)

    async def create_sandbox_call(
        self,
        *,
        institute_id: str,
        owner_uid: str,
        recipient_ref: str,
        contact: str,
        direction: str = "outbound",
        provider_name: str = "sandbox",
        idempotency_key: str | None = None,
        simulate_outcome: str = "completed",
    ) -> CallRecord:
        if provider_name != "sandbox":
            raise AuthorizationError(
                "REAL_CALLS_DISABLED",
                "Only the local 'sandbox' provider may create calls in Phase 7.",
            )
        if self.auth_gateway.global_kill_switch_active:
            raise ConflictError("KILL_SWITCH_ACTIVE", "Global telephony kill switch is active.")
        if institute_id in self.auth_gateway.disabled_institutes:
            raise AuthorizationError(
                "INSTITUTE_CALLING_DISABLED",
                "Calling is disabled for this institute.",
            )

        async with self._lock:
            if idempotency_key:
                existing_id = self._idempotency_index.get((institute_id, idempotency_key))
                if existing_id and existing_id in self._calls:
                    return self._calls[existing_id]

            active_count = sum(1 for c in self._calls.values() if c.state in ACTIVE_CALL_STATES)
            if active_count >= self._settings.voice_ai_max_concurrent_sessions:
                raise ConflictError(
                    "MAX_CONCURRENT_CALLS_REACHED",
                    "Global concurrent sandbox call limit reached.",
                )

            call_id = f"CALL_{secrets.token_hex(6).upper()}"
            now = datetime.now(UTC)
            record = CallRecord(
                call_id=call_id,
                provider_call_ref=f"SBX_{secrets.token_hex(5).upper()}",
                institute_id=institute_id,
                owner_uid=owner_uid,
                recipient_ref=recipient_ref,
                masked_contact=mask_contact(contact),
                direction="inbound" if direction == "inbound" else "outbound",
                provider="sandbox",
                state=CallState.CREATED,
                provider_status="sandbox_created",
                conversation_status="idle",
                is_sandbox=True,
                recording_enabled=False,
                idempotency_key=idempotency_key,
                outcome=simulate_outcome,
                created_at=now,
                updated_at=now,
            )
            self._calls[call_id] = record
            if idempotency_key:
                self._idempotency_index[(institute_id, idempotency_key)] = call_id
            return record

    async def transition_call(
        self,
        *,
        call_id: str,
        target_state: CallState,
        provider_status: str | None = None,
        conversation_status: str | None = None,
        reason: str | None = None,
    ) -> CallRecord:
        async with self._lock:
            record = self._calls.get(call_id)
            if record is None:
                raise NotFoundError("CALL_NOT_FOUND", "Call record not found.")
            if not can_transition_call(record.state, target_state):
                raise InvalidTransitionError(
                    f"Cannot transition call from {record.state.value} to {target_state.value}.",
                    details={"from_state": record.state.value, "to_state": target_state.value},
                )
            now = datetime.now(UTC)
            record.state = target_state
            record.updated_at = now
            if provider_status:
                record.provider_status = provider_status
            if conversation_status:
                record.conversation_status = conversation_status
            if target_state == CallState.ANSWERED and record.answered_at is None:
                record.answered_at = now
            if target_state in TERMINAL_CALL_STATES:
                record.ended_at = now
                record.termination_reason = reason or target_state.value.lower()
            return record

    async def cancel_call(
        self,
        *,
        call_id: str,
        institute_id: str | None,
        is_super_admin: bool,
        reason: str = "Cancelled by administrator.",
    ) -> CallRecord:
        record = self.get_call(
            call_id=call_id,
            institute_id=institute_id,
            is_super_admin=is_super_admin,
        )
        if record.state in TERMINAL_CALL_STATES:
            return record
        return await self.transition_call(
            call_id=call_id,
            target_state=CallState.CANCELLED,
            provider_status="cancelled",
            conversation_status="stopped",
            reason=reason,
        )

    def get_call(
        self,
        *,
        call_id: str,
        institute_id: str | None,
        is_super_admin: bool,
    ) -> CallRecord:
        record = self._calls.get(call_id)
        if record is None:
            raise NotFoundError("CALL_NOT_FOUND", "Call record not found.")
        if not is_super_admin and record.institute_id != institute_id:
            raise AuthorizationError(
                "CROSS_TENANT_ACCESS_DENIED",
                "Cannot access another institute's call record.",
            )
        return record

    def list_calls(
        self,
        *,
        institute_id: str | None,
        is_super_admin: bool,
        limit: int = 50,
    ) -> list[CallRecord]:
        items = list(self._calls.values())
        if not is_super_admin:
            items = [c for c in items if c.institute_id == institute_id]
        items.sort(key=lambda c: c.created_at, reverse=True)
        return items[:limit]

    async def trigger_emergency_stop(
        self,
        *,
        scope: str = "global",
        target_id: str | None = None,
        reason: str = "Emergency stop triggered.",
    ) -> dict[str, object]:
        cancelled_ids: list[str] = []
        async with self._lock:
            self.emergency_stops_triggered += 1
            if scope == "global":
                self.auth_gateway.global_kill_switch_active = True
            elif scope == "institute" and target_id:
                self.auth_gateway.disabled_institutes.add(target_id)
            elif scope == "provider" and target_id:
                self.auth_gateway.disabled_providers.add(target_id)

            now = datetime.now(UTC)
            for call in self._calls.values():
                if call.state in TERMINAL_CALL_STATES:
                    continue
                should_cancel = (
                    scope == "global"
                    or (scope == "institute" and call.institute_id == target_id)
                    or (scope == "provider" and call.provider == target_id)
                )
                if should_cancel:
                    call.state = CallState.CANCELLED
                    call.provider_status = "emergency_stopped"
                    call.conversation_status = "stopped"
                    call.termination_reason = reason
                    call.updated_at = now
                    call.ended_at = now
                    cancelled_ids.append(call.call_id)
        return {
            "scope": scope,
            "target_id": target_id,
            "global_kill_switch_active": self.auth_gateway.global_kill_switch_active,
            "cancelled_call_ids": cancelled_ids,
        }

    async def process_verified_webhook(
        self,
        *,
        provider: str,
        raw_body: bytes,
        signature: str | None,
        timestamp: str | None,
        event_id: str | None,
        payload: dict[str, Any],
    ) -> dict[str, object]:
        is_new = self.webhook_verifier.verify(
            secret=self._settings.telephony_webhook_secret,
            signature=signature,
            timestamp=timestamp,
            raw_body=raw_body,
            event_id=event_id,
        )
        if not is_new:
            return {"status": "duplicate_ignored", "provider": provider, "event_id": event_id}

        self.webhook_events_processed += 1
        call_id = payload.get("call_id")
        target_state_str = payload.get("state")
        updated_state: str | None = None
        if isinstance(call_id, str) and isinstance(target_state_str, str) and call_id in self._calls:
            try:
                target = CallState(target_state_str.upper())
                record = self._calls[call_id]
                if record.state not in TERMINAL_CALL_STATES and can_transition_call(record.state, target):
                    updated = await self.transition_call(
                        call_id=call_id,
                        target_state=target,
                        provider_status=f"webhook:{target.value.lower()}",
                    )
                    updated_state = updated.state.value
            except ValueError:
                updated_state = None
        return {
            "status": "processed",
            "provider": provider,
            "event_id": event_id,
            "updated_state": updated_state,
        }

    def metrics_snapshot(self) -> dict[str, object]:
        active = sum(1 for c in self._calls.values() if c.state in ACTIVE_CALL_STATES)
        return {
            "total_calls": len(self._calls),
            "active_sandbox_calls": active,
            "global_outbound_enabled": self.auth_gateway.global_outbound_enabled,
            "global_kill_switch_active": self.auth_gateway.global_kill_switch_active,
            "disabled_institutes": sorted(self.auth_gateway.disabled_institutes),
            "disabled_providers": sorted(self.auth_gateway.disabled_providers),
            "emergency_stops_triggered": self.emergency_stops_triggered,
            "webhooks": {
                "verified": self.webhook_verifier.verified_count,
                "rejected": self.webhook_verifier.rejected_count,
                "duplicates": self.webhook_verifier.duplicate_count,
                "processed": self.webhook_events_processed,
            },
        }
