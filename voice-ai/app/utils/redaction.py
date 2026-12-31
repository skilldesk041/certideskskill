"""Sensitive-data redaction helpers for logs, audit events, and error diagnostics."""

from __future__ import annotations

import re
from typing import Any

SENSITIVE_KEY_PATTERN = re.compile(
    r"(password|secret|token|cookie|otp|private[_-]?key|authorization|api[_-]?key|"
    r"credential|session[_-]?secret|webhook[_-]?secret)",
    re.IGNORECASE,
)

BEARER_PATTERN = re.compile(r"Bearer\s+[A-Za-z0-9\-._~+/]+=*", re.IGNORECASE)
PHONE_PATTERN = re.compile(r"\+?\d[\d\s\-()]{8,}\d")
EMAIL_PATTERN = re.compile(r"([A-Za-z0-9._%+-])[A-Za-z0-9._%+-]*(@[A-Za-z0-9.-]+\.[A-Za-z]{2,})")

REDACTED = "[REDACTED]"


def redact_string(value: str, max_length: int = 500) -> str:
    """Redact bearer tokens, phone numbers, and emails from free-form text."""
    sanitized = BEARER_PATTERN.sub(f"Bearer {REDACTED}", value)
    sanitized = EMAIL_PATTERN.sub(r"\1***\2", sanitized)
    sanitized = PHONE_PATTERN.sub("[REDACTED_PHONE]", sanitized)
    if len(sanitized) > max_length:
        return f"{sanitized[:max_length]}..."
    return sanitized


def redact_mapping(data: dict[str, Any]) -> dict[str, Any]:
    """Recursively redact sensitive keys and string values from a dictionary."""
    clean: dict[str, Any] = {}
    for key, value in data.items():
        if SENSITIVE_KEY_PATTERN.search(key):
            clean[key] = REDACTED
        elif isinstance(value, dict):
            clean[key] = redact_mapping(value)
        elif isinstance(value, list):
            clean[key] = [
                redact_mapping(item)
                if isinstance(item, dict)
                else (redact_string(item) if isinstance(item, str) else item)
                for item in value
            ]
        elif isinstance(value, str):
            clean[key] = redact_string(value)
        else:
            clean[key] = value
    return clean
