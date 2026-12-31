"""Centralized fail-closed reminder suppression engine.

Mandatory consent, privacy, and suppression rules override all configurable rules.
"""

from __future__ import annotations

from app.models.automation import SuppressionCheckResult, SyntheticFeeCandidate


def evaluate_suppression(
    candidate: SyntheticFeeCandidate | None,
    *,
    emergency_stop_active: bool = False,
    institute_automation_enabled: bool = True,
    current_hour_local: int = 12,
    window_start_hour: int = 9,
    window_end_hour: int = 19,
    max_reminders_per_7_days: int = 2,
    duplicate_job_exists: bool = False,
) -> SuppressionCheckResult:
    """Evaluate all 14 mandatory suppression checks; fail closed when data is missing."""
    reasons: list[str] = []
    categories: list[str] = []

    if emergency_stop_active:
        reasons.append("Global emergency stop is active.")
        categories.append("emergency_stop")
    if not institute_automation_enabled:
        reasons.append("Institute automation is currently disabled.")
        categories.append("institute_disabled")
    if candidate is None:
        reasons.append("Required fee/consent record could not be verified (fail closed).")
        categories.append("unverifiable_record")
        return SuppressionCheckResult(
            suppressed=True, reasons=reasons, categories=categories, fail_closed=True
        )

    if candidate.opted_out:
        reasons.append("Recipient has opted out of automated reminders.")
        categories.append("opt_out")
    if candidate.wrong_number:
        reasons.append("Contact is marked as wrong number.")
        categories.append("wrong_number")
    if not candidate.consent_granted:
        reasons.append("Explicit communication consent is missing or withdrawn.")
        categories.append("consent_missing")
    if not candidate.has_authorized_adult:
        reasons.append("Authorized adult fee payer is missing or unverified.")
        categories.append("recipient_authorization_required")
    if candidate.is_minor and not candidate.has_authorized_adult:
        reasons.append("Minor student cannot be targeted directly for fee collection.")
        categories.append("minor_protection")
    if candidate.overdue_paise <= 0 and candidate.remaining_paise <= 0:
        reasons.append("Account is fully paid.")
        categories.append("already_paid")
    if candidate.has_dispute:
        reasons.append("Active fee dispute pending human review.")
        categories.append("fee_dispute")
    if candidate.pending_payment_verification:
        reasons.append("Unresolved payment claim requires staff verification.")
        categories.append("pending_payment_verification")
    if candidate.has_pending_promise:
        reasons.append("Existing payment promise is pending follow-up.")
        categories.append("existing_payment_promise")
    if candidate.has_active_conversation:
        reasons.append("Recipient already has an active conversation.")
        categories.append("active_conversation")
    if candidate.has_pending_escalation:
        reasons.append("Human escalation is currently pending.")
        categories.append("human_escalation_pending")
    if candidate.reminders_last_7_days >= max_reminders_per_7_days:
        reasons.append(
            f"Frequency limit reached ({candidate.reminders_last_7_days}/{max_reminders_per_7_days} in 7 days)."
        )
        categories.append("frequency_limit")
    if not (window_start_hour <= current_hour_local < window_end_hour):
        reasons.append(
            f"Current hour ({current_hour_local:02d}:00) is outside permitted window "
            f"({window_start_hour:02d}:00-{window_end_hour:02d}:00)."
        )
        categories.append("restricted_hours")
    if duplicate_job_exists:
        reasons.append("A duplicate reminder job is already scheduled for this recipient.")
        categories.append("duplicate_reminder")

    return SuppressionCheckResult(
        suppressed=len(reasons) > 0,
        reasons=reasons,
        categories=categories,
        fail_closed=False,
    )
