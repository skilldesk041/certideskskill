"""Response validation pipeline and sentence boundary splitter (Phase 4 TTS-ready)."""

from __future__ import annotations

import re

from app.models.conversation import ConversationLanguage, ResponseValidationResult
from app.services.conversation.security_guard import filter_sensitive_output

_SENTENCE_SPLIT_RE = re.compile(r"(?<=[.!?।])\s+")


def split_sentences(text: str) -> list[str]:
    """Split validated reply into clean sentence units for future Phase 4 TTS streaming."""
    cleaned = text.strip()
    if not cleaned:
        return []
    parts = [p.strip() for p in _SENTENCE_SPLIT_RE.split(cleaned) if p.strip()]
    return parts or [cleaned]


def safe_fallback_response(language: ConversationLanguage) -> str:
    if language == "hi":
        return (
            "मैं आपकी सही जानकारी के साथ मदद करना चाहता हूँ। "
            "मैं इसे हमारे अधिकृत स्टाफ टीम को सौंप रहा हूँ।"
        )
    if language == "hinglish":
        return (
            "Main aapko sahi jaankari dena chahta hoon. "
            "Is request ke liye main aapko hamari staff team se connect kar raha hoon."
        )
    return (
        "I want to make sure you receive accurate information. "
        "I am escalating this request to our authorized staff team."
    )


def validate_response(
    text: str,
    *,
    max_length: int,
    language: ConversationLanguage,
    recipient_verified: bool,
    allowed_fee_amounts: set[float] | None = None,
) -> tuple[str, ResponseValidationResult]:
    """Validate candidate output before forwarding to clients or future TTS."""
    candidate = text.strip()
    violations: list[str] = []
    checks: dict[str, bool] = {}

    checks["non_empty"] = bool(candidate)
    if not checks["non_empty"]:
        violations.append("empty_response")

    checks["length_ok"] = len(candidate) <= max_length
    if not checks["length_ok"]:
        candidate = candidate[: max_length - 3].rsplit(" ", 1)[0].rstrip(" ,;:") + "..."

    sensitive = filter_sensitive_output(candidate)
    checks["no_sensitive_content"] = len(sensitive) == 0
    violations.extend(sensitive)

    # Guard: never allow INR figures in output before recipient verification.
    has_currency_figure = bool(
        re.search(r"(?:₹|rs\.?|inr)\s*\d+", candidate, re.IGNORECASE)
    )
    if not recipient_verified and has_currency_figure:
        checks["verification_privacy_guard"] = False
        violations.append("fee_disclosed_before_verification")
    else:
        checks["verification_privacy_guard"] = True

    # Guard: if tool returned authoritative fee amounts, verify LLM did not invent a different figure.
    if recipient_verified and has_currency_figure and allowed_fee_amounts is not None:
        mentioned = [
            float(m.replace(",", ""))
            for m in re.findall(r"(?:₹|rs\.?|inr)\s*(\d{1,3}(?:,\d{2,3})*|\d+)", candidate, re.I)
        ]
        unmatched = [val for val in mentioned if all(abs(val - a) > 1.0 for a in allowed_fee_amounts)]
        checks["financial_fact_verified"] = len(unmatched) == 0
        if not checks["financial_fact_verified"]:
            violations.append("unverified_monetary_figure")
    else:
        checks["financial_fact_verified"] = True

    critical_violations = [
        v
        for v in violations
        if v
        in {
            "empty_response",
            "requests_otp_or_pin",
            "requests_full_card",
            "leaks_api_key",
            "leaks_system_prompt",
            "pressures_or_threatens",
            "fee_disclosed_before_verification",
            "unverified_monetary_figure",
        }
    ]
    if critical_violations:
        fallback = safe_fallback_response(language)
        return (
            fallback,
            ResponseValidationResult(
                passed=False,
                checks=checks,
                violations=critical_violations,
                fallback_used=True,
            ),
        )

    return (
        candidate,
        ResponseValidationResult(
            passed=True,
            checks=checks,
            violations=violations,
            fallback_used=False,
        ),
    )
