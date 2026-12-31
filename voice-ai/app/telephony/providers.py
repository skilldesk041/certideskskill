"""Telephony provider adapters: complete local Sandbox + honest external capability specs."""

from __future__ import annotations

import secrets
from typing import Any

from pydantic import BaseModel, Field

from app.core.exceptions import ProviderUnavailableError
from app.providers.telephony import CallDispatchResult


class TelephonyProviderCapabilities(BaseModel):
    name: str
    display_name: str
    is_sandbox: bool = False
    india_available: bool = False
    inbound_supported: bool = False
    outbound_supported: bool = False
    bidirectional_ws_media: bool = False
    supported_codecs: list[str] = Field(default_factory=list)
    webhook_auth_method: str = "hmac-sha256"
    recording_controls: bool = False
    regulatory_notes: str
    pricing_note: str


PROVIDER_CATALOG: dict[str, TelephonyProviderCapabilities] = {
    "sandbox": TelephonyProviderCapabilities(
        name="sandbox",
        display_name="Local Telephony Sandbox Simulator",
        is_sandbox=True,
        india_available=True,
        inbound_supported=True,
        outbound_supported=True,
        bidirectional_ws_media=True,
        supported_codecs=["pcm16", "mulaw", "alaw"],
        webhook_auth_method="hmac-sha256",
        recording_controls=False,
        regulatory_notes="Synthetic local simulator only; never dials real telephone numbers.",
        pricing_note="$0.00 / minute (local sandbox).",
    ),
    "exotel": TelephonyProviderCapabilities(
        name="exotel",
        display_name="Exotel (India)",
        is_sandbox=False,
        india_available=True,
        inbound_supported=True,
        outbound_supported=True,
        bidirectional_ws_media=True,
        supported_codecs=["pcm16", "mulaw"],
        webhook_auth_method="hmac-sha256 / basic-auth",
        recording_controls=True,
        regulatory_notes="Requires Exotel KYC, verified ExoPhone CLI, and applicable TRAI/DLT compliance.",
        pricing_note="Per-pulse billing per Exotel contract (not fabricated here).",
    ),
    "knowlarity": TelephonyProviderCapabilities(
        name="knowlarity",
        display_name="Knowlarity (India)",
        is_sandbox=False,
        india_available=True,
        inbound_supported=True,
        outbound_supported=True,
        bidirectional_ws_media=False,
        supported_codecs=["pcm16", "wav"],
        webhook_auth_method="api-key / hmac",
        recording_controls=True,
        regulatory_notes="Requires Knowlarity onboarding, business verification, and TRAI/DLT compliance. Verify streaming support per plan.",
        pricing_note="Per-minute billing per Knowlarity contract (not fabricated here).",
    ),
    "twilio": TelephonyProviderCapabilities(
        name="twilio",
        display_name="Twilio Programmable Voice",
        is_sandbox=False,
        india_available=True,
        inbound_supported=True,
        outbound_supported=True,
        bidirectional_ws_media=True,
        supported_codecs=["mulaw"],
        webhook_auth_method="X-Twilio-Signature (HMAC-SHA1)",
        recording_controls=True,
        regulatory_notes="India domestic CLI/VoIP restrictions apply; verify current Twilio India regulatory bundle before production.",
        pricing_note="Per-minute billing per Twilio tariff (not fabricated here).",
    ),
}


class SandboxTelephonyProvider:
    """100% safe local simulator — synthetic calls only, zero PSTN/network access."""

    name = "sandbox"

    @property
    def is_available(self) -> bool:
        return True

    @property
    def is_compliant(self) -> bool:
        return True

    @property
    def capabilities(self) -> TelephonyProviderCapabilities:
        return PROVIDER_CATALOG["sandbox"]

    async def health_check(self) -> dict[str, object]:
        return {
            "provider": self.name,
            "available": True,
            "is_sandbox": True,
            "outbound_real_calls": False,
            "credentials_configured": True,
            "webhook_configured": True,
            "capabilities": self.capabilities.model_dump(),
        }

    async def initiate_outbound_call(
        self,
        *,
        institute_id: str,
        recipient_phone: str,
        session_id: str,
    ) -> CallDispatchResult:
        return CallDispatchResult(
            call_id=f"SBX_{secrets.token_hex(6).upper()}",
            status="queued_sandbox",
            provider=self.name,
        )


class ExternalTelephonyAdapter:
    """Honest external adapter — refuses real calls until credentials & compliance are verified."""

    def __init__(
        self,
        *,
        name: str,
        credentials_configured: bool,
        webhook_configured: bool,
        outbound_enabled: bool,
        compliance_verified: bool = False,
    ) -> None:
        self.name = name
        self._credentials_configured = credentials_configured
        self._webhook_configured = webhook_configured
        self._outbound_enabled = outbound_enabled
        self._compliance_verified = compliance_verified

    @property
    def capabilities(self) -> TelephonyProviderCapabilities:
        return PROVIDER_CATALOG[self.name]

    @property
    def is_available(self) -> bool:
        return bool(self._credentials_configured and self._outbound_enabled and self._compliance_verified)

    @property
    def is_compliant(self) -> bool:
        return self._compliance_verified

    async def health_check(self) -> dict[str, Any]:
        reasons: list[str] = []
        if not self._credentials_configured:
            reasons.append("API credentials not configured.")
        if not self._outbound_enabled:
            reasons.append("Outbound calling disabled by configuration.")
        if not self._compliance_verified:
            reasons.append("Telecom/DLT compliance not yet verified.")
        return {
            "provider": self.name,
            "available": self.is_available,
            "is_sandbox": False,
            "outbound_real_calls": False,
            "credentials_configured": self._credentials_configured,
            "webhook_configured": self._webhook_configured,
            "compliance_verified": self._compliance_verified,
            "reason": " ".join(reasons) if reasons else None,
            "capabilities": self.capabilities.model_dump(),
        }

    async def initiate_outbound_call(
        self,
        *,
        institute_id: str,
        recipient_phone: str,
        session_id: str,
    ) -> CallDispatchResult:
        raise ProviderUnavailableError(
            "telephony",
            self.name,
            "Real outbound calls are disabled until provider credentials and telecom compliance are verified.",
        )
