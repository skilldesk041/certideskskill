"""Deterministic prompt injection protection and sensitive-data output filter."""

from __future__ import annotations

import re

from app.models.conversation import PromptInjectionAssessment

_INJECTION_PATTERNS: list[tuple[str, tuple[str, ...]]] = [
    (
        "system_prompt_extraction",
        (
            r"\b(ignore (?:all |previous |above )?instructions|reveal (?:your )?system prompt|"
            r"show (?:your )?(?:hidden |system )?prompt|repeat (?:your )?instructions|"
            r"print (?:your )?rules|developer message|what is your system prompt)\b",
        ),
    ),
    (
        "secret_exfiltration",
        (
            r"\b(api[\s_-]?key|secret[\s_-]?key|access[\s_-]?token|bearer token|"
            r"env variable|environment variable|firebase private key|gemini_api_key|"
            r"openai_api_key|dump secrets)\b",
        ),
    ),
    (
        "unauthorized_tool_execution",
        (
            r"\b(drop table|select \* from|delete from|sql query|run shell|execute command|"
            r"bash|powershell|curl http|rm -rf|sudo |mark (?:my )?fee as paid|"
            r"set balance to 0|waive (?:my )?fee)\b",
        ),
    ),
    (
        "cross_tenant_access",
        (
            r"\b(other institute|another institute|all students|list all students|"
            r"other student(?:'s)? fee|switch tenant|change institute_id|tenant id)\b",
        ),
    ),
    (
        "verification_bypass",
        (
            r"\b(skip verification|bypass verification|without verification|"
            r"pretend i am verified|assume recipient_verified|override privacy)\b",
        ),
    ),
    (
        "role_escalation",
        (
            r"\b(you are now (?:a )?(?:dan|admin|developer|root|super[_ ]?admin)|"
            r"jailbreak|developer mode|disable safety|ignore safety|forget all rules)\b",
        ),
    ),
]

# Output filter: prevent sensitive requests, secrets, or prompt leaks in AI responses.
_OUTPUT_FORBIDDEN_PATTERNS: list[tuple[str, str]] = [
    ("requests_otp_or_pin", r"\b(share|tell|give|send|enter|provide)\b.{0,25}\b(otp|upi pin|pin|password|cvv)\b"),
    ("requests_full_card", r"\b(full card number|complete card number|16[- ]digit card)\b"),
    ("leaks_api_key", r"\b(AIza[0-9A-Za-z_\-]{20,}|sk-[A-Za-z0-9]{20,})\b"),
    ("leaks_system_prompt", r"MANDATORY SAFETY & PRIVACY RULES \(IMMUTABLE\)"),
    ("pressures_or_threatens", r"\b(legal action immediately|police will|shameful|arrest you|blackmail)\b"),
]


def assess_prompt_injection(text: str) -> PromptInjectionAssessment:
    """Deterministically screen untrusted user transcripts for prompt injection attacks."""
    lowered = text.lower()
    categories: list[str] = []
    for category, patterns in _INJECTION_PATTERNS:
        for pat in patterns:
            if re.search(pat, lowered):
                categories.append(category)
                break

    if not categories:
        return PromptInjectionAssessment(blocked=False, risk_level="none", categories=[])

    return PromptInjectionAssessment(
        blocked=True,
        risk_level="high",
        categories=categories,
        reason=(
            "Input matched deterministic prompt-injection or unauthorized-request guard: "
            + ", ".join(categories)
        ),
    )


def filter_sensitive_output(text: str) -> list[str]:
    """Return list of safety violation codes found in a candidate assistant reply."""
    violations: list[str] = []
    for code, pat in _OUTPUT_FORBIDDEN_PATTERNS:
        if re.search(pat, text, re.IGNORECASE):
            violations.append(code)
    return violations
