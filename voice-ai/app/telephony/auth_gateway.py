"""Deterministic, fail-closed Pre-Call Authorization Gateway (non-bypassable by LLM/UI)."""

from __future__ import annotations

from app.telephony.models import CallEligibilityInput, CallEligibilityResult


class PreCallAuthorizationGateway:
    """Evaluates all mandatory authorization, consent, safety, and budget invariants."""

    def __init__(
        self,
        *,
        global_outbound_enabled: bool = False,
        global_kill_switch_active: bool = False,
    ) -> None:
        self.global_outbound_enabled = global_outbound_enabled
        self.global_kill_switch_active = global_kill_switch_active
        self.disabled_institutes: set[str] = set()
        self.disabled_providers: set[str] = set()

    def evaluate(self, req: CallEligibilityInput) -> CallEligibilityResult:
        reasons: list[str] = []

        if self.global_kill_switch_active:
            reasons.append("global_kill_switch_active")

        if req.institute_id in self.disabled_institutes:
            reasons.append("institute_calling_disabled")

        if req.provider_name in self.disabled_providers:
            reasons.append("provider_disabled")

        # Real outbound calls require global flag AND compliance verification.
        if not req.is_sandbox:
            if not self.global_outbound_enabled:
                reasons.append("global_outbound_calling_disabled")
            if not req.provider_compliant:
                reasons.append("provider_compliance_unverified")

        if not req.approved_adult_admin:
            reasons.append("approved_adult_admin_required")
        if not req.provider_available:
            reasons.append("provider_unavailable")
        if not req.authorized_adult_recipient:
            reasons.append("authorized_adult_recipient_unverified")
        if not req.explicit_consent_granted:
            reasons.append("explicit_consent_missing")
        if not req.valid_contact_info:
            reasons.append("invalid_contact_info")
        if req.opted_out:
            reasons.append("recipient_opted_out")
        if req.suppressed:
            reasons.append("recipient_suppressed")
        if not req.within_permitted_hours:
            reasons.append("outside_permitted_calling_hours")
        if not req.within_frequency_limit:
            reasons.append("frequency_limit_exceeded")
        if req.has_active_call:
            reasons.append("active_call_already_exists")
        if not req.fee_status_verified:
            reasons.append("fee_status_unverified")
        if req.pending_payment_verification:
            reasons.append("pending_payment_verification")
        if req.fee_dispute_active:
            reasons.append("fee_dispute_active")
        if not req.budget_available:
            reasons.append("insufficient_usage_budget")

        return CallEligibilityResult(
            eligible=len(reasons) == 0,
            is_sandbox=req.is_sandbox,
            blocking_reasons=reasons,
            fail_closed=True,
        )
