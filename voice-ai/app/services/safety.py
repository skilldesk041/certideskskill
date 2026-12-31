"""Calling safety, consent, opt-out, and compliance policy evaluation."""

from __future__ import annotations

from typing import Protocol, runtime_checkable
from zoneinfo import ZoneInfo

from app.models.safety import (
    CallingWindow,
    ConsentStatus,
    SafetyEvaluationRequest,
    SafetyEvaluationResult,
)


@runtime_checkable
class CallingSafetyPolicy(Protocol):
    async def evaluate(self, request: SafetyEvaluationRequest) -> SafetyEvaluationResult: ...


class DefaultCallingSafetyPolicy:
    """Enforces consent, DND/suppression, calling hours, retry cap, and outbound kill-switch."""

    def __init__(
        self,
        *,
        outbound_calling_enabled: bool = False,
        calling_window: CallingWindow | None = None,
    ) -> None:
        self._outbound_calling_enabled = outbound_calling_enabled
        self._calling_window = calling_window or CallingWindow()

    async def evaluate(self, request: SafetyEvaluationRequest) -> SafetyEvaluationResult:
        reasons: list[str] = []
        requires_escalation = False

        if not self._outbound_calling_enabled:
            reasons.append("outbound_calling_disabled")

        if not request.is_authorized_adult_payer:
            reasons.append("recipient_not_verified_authorized_adult")
            requires_escalation = True

        if request.consent_status != ConsentStatus.GRANTED:
            reasons.append(f"consent_{request.consent_status.value}")

        if request.is_opted_out:
            reasons.append("recipient_opted_out")

        if request.is_suppressed:
            reasons.append("recipient_suppressed")

        if request.payment_already_received:
            reasons.append("payment_already_received")

        if request.attempt_count >= request.max_attempts:
            reasons.append("max_retry_attempts_reached")

        if not request.recording_disclosure_ready:
            reasons.append("recording_disclosure_missing")

        local_dt = request.evaluated_at.astimezone(ZoneInfo(self._calling_window.timezone))
        if local_dt.weekday() not in self._calling_window.allowed_weekdays:
            reasons.append("outside_permitted_calling_days")
        local_time = local_dt.timetz().replace(tzinfo=None)
        if not (self._calling_window.start_time <= local_time <= self._calling_window.end_time):
            reasons.append("outside_permitted_calling_hours")

        return SafetyEvaluationResult(
            allowed=len(reasons) == 0,
            outbound_calling_enabled=self._outbound_calling_enabled,
            blocking_reasons=reasons,
            requires_human_escalation=requires_escalation,
        )
