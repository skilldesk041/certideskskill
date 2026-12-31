"""Typed exceptions mapped to safe structured API error responses."""

from __future__ import annotations

from typing import Any


class VoiceAIError(Exception):
    """Base domain exception with HTTP status and machine-readable code."""

    def __init__(
        self,
        status_code: int,
        code: str,
        message: str,
        details: dict[str, Any] | None = None,
    ) -> None:
        super().__init__(message)
        self.status_code = status_code
        self.code = code
        self.message = message
        self.details: dict[str, Any] = details or {}


class AuthenticationError(VoiceAIError):
    def __init__(self, code: str = "UNAUTHORIZED", message: str = "Authentication required."):
        super().__init__(401, code, message)


class AuthorizationError(VoiceAIError):
    def __init__(self, code: str = "FORBIDDEN", message: str = "Access denied."):
        super().__init__(403, code, message)


class NotFoundError(VoiceAIError):
    def __init__(self, code: str = "NOT_FOUND", message: str = "Resource not found."):
        super().__init__(404, code, message)


class ConflictError(VoiceAIError):
    def __init__(self, code: str = "CONFLICT", message: str = "Resource conflict."):
        super().__init__(409, code, message)


class InvalidTransitionError(VoiceAIError):
    def __init__(self, message: str, details: dict[str, Any] | None = None):
        super().__init__(409, "INVALID_STATE_TRANSITION", message, details)


class ProviderUnavailableError(VoiceAIError):
    def __init__(self, provider_type: str, provider_name: str, reason: str):
        super().__init__(
            503,
            "PROVIDER_UNAVAILABLE",
            f"{provider_type.upper()} provider '{provider_name}' is unavailable: {reason}",
            {"provider_type": provider_type, "provider_name": provider_name},
        )


class RateLimitError(VoiceAIError):
    def __init__(self, retry_after_seconds: int):
        super().__init__(
            429,
            "RATE_LIMIT_EXCEEDED",
            "Too many requests. Please slow down.",
            {"retry_after_seconds": retry_after_seconds},
        )
