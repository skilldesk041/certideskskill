"""Modular payment providers: Sandbox simulator + honest Razorpay test-mode adapter."""

from __future__ import annotations

import hashlib
import hmac
import secrets
from typing import Protocol, runtime_checkable

from pydantic import BaseModel

from app.core.exceptions import ProviderUnavailableError


class PaymentLinkResult(BaseModel):
    link_id: str
    short_url: str
    provider: str
    is_sandbox: bool


def verify_hmac_sha256_raw_body(raw_body: bytes, signature: str | None, secret: str | None) -> bool:
    """Matches CertiDesk src/lib/security/razorpay.ts raw-body HMAC-SHA256 verification."""
    if not raw_body or not signature or not secret:
        return False
    expected = hmac.new(secret.encode("utf-8"), raw_body, hashlib.sha256).hexdigest()
    return hmac.compare_digest(expected.lower(), signature.strip().lower())


@runtime_checkable
class PaymentProvider(Protocol):
    name: str

    @property
    def is_available(self) -> bool: ...

    async def health_check(self) -> dict[str, object]: ...

    async def create_payment_link(
        self,
        *,
        request_id: str,
        amount_paise: int,
        currency: str,
        description: str,
    ) -> PaymentLinkResult: ...


class SandboxPaymentProvider:
    """Local test-mode payment simulator (never touches live money or banking credentials)."""

    name = "sandbox"

    @property
    def is_available(self) -> bool:
        return True

    async def health_check(self) -> dict[str, object]:
        return {
            "provider": self.name,
            "available": True,
            "mode": "sandbox",
            "live_payments_enabled": False,
            "currency": "INR",
        }

    async def create_payment_link(
        self,
        *,
        request_id: str,
        amount_paise: int,
        currency: str,
        description: str,
    ) -> PaymentLinkResult:
        link_id = f"SBX_PL_{secrets.token_hex(5).upper()}"
        return PaymentLinkResult(
            link_id=link_id,
            short_url=f"https://sandbox.certidesk.local/pay/{link_id}",
            provider=self.name,
            is_sandbox=True,
        )


class RazorpayTestProvider:
    """Honest Razorpay test-mode adapter (disabled unless test keys are configured)."""

    name = "razorpay_test"

    def __init__(
        self,
        *,
        key_id: str | None = None,
        key_secret: str | None = None,
        webhook_secret: str | None = None,
    ) -> None:
        self._key_id = key_id
        self._key_secret = key_secret
        self._webhook_secret = webhook_secret

    @property
    def is_available(self) -> bool:
        return bool(
            self._key_id
            and self._key_secret
            and self._key_id.startswith("rzp_test_")
        )

    async def health_check(self) -> dict[str, object]:
        reason: str | None = None
        if not self._key_id or not self._key_secret:
            reason = "Razorpay test-mode keys are not configured."
        elif not self._key_id.startswith("rzp_test_"):
            reason = "Only rzp_test_* keys are permitted in Phase 9."
        return {
            "provider": self.name,
            "available": self.is_available,
            "mode": "test",
            "live_payments_enabled": False,
            "webhook_secret_configured": bool(self._webhook_secret),
            "currency": "INR",
            "reason": reason,
        }

    async def create_payment_link(
        self,
        *,
        request_id: str,
        amount_paise: int,
        currency: str,
        description: str,
    ) -> PaymentLinkResult:
        if not self.is_available:
            raise ProviderUnavailableError(
                "payment",
                self.name,
                "Razorpay test-mode credentials (rzp_test_*) are not configured.",
            )
        raise ProviderUnavailableError(
            "payment",
            self.name,
            "External Razorpay network call deferred pending authorized test merchant credentials.",
        )
