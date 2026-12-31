"""Restricted HTTP gateway connecting Python Voice AI to CertiDesk backend APIs.

Never falls back silently from failed authorized integration to synthetic data.
Never grants the LLM direct Firestore access.
"""

from __future__ import annotations

from typing import Any, Literal

import httpx
from pydantic import BaseModel, Field

from app.core.exceptions import AuthorizationError, ProviderUnavailableError

IntegrationMode = Literal["synthetic_sandbox", "authorized_integration"]

PHASE6_TOOL_CATALOG: tuple[dict[str, object], ...] = (
    {"name": "getStudentContext", "access": "read_only", "requires_verification": True},
    {"name": "getVerifiedFeeStatus", "access": "read_only", "requires_verification": True},
    {"name": "getOutstandingInstallments", "access": "read_only", "requires_verification": True},
    {"name": "getLatestPaymentStatus", "access": "read_only", "requires_verification": True},
    {"name": "getInstituteInformation", "access": "read_only", "requires_verification": False},
    {"name": "getRecipientAuthorization", "access": "read_only", "requires_verification": False},
    {"name": "getCommunicationConsent", "access": "read_only", "requires_verification": False},
    {"name": "getExistingFollowUp", "access": "read_only", "requires_verification": True},
    {"name": "getExistingPaymentPromise", "access": "read_only", "requires_verification": True},
    {"name": "proposePaymentPromise", "access": "proposal_only", "requires_verification": True},
    {"name": "proposeCallback", "access": "proposal_only", "requires_verification": False},
    {"name": "proposeFeeDispute", "access": "proposal_only", "requires_verification": True},
    {"name": "proposeHumanEscalation", "access": "proposal_only", "requires_verification": False},
    {"name": "requestOptOut", "access": "deterministic_guard", "requires_verification": False},
)


class GatewayResult(BaseModel):
    mode: IntegrationMode
    ok: bool = True
    data: dict[str, Any] = Field(default_factory=dict)
    fee_mutation_applied: Literal[False] = False


class CertiDeskIntegrationGateway:
    """Server-side authenticated gateway to Next.js CertiDesk integration endpoints."""

    def __init__(
        self,
        *,
        base_url: str | None = None,
        timeout_seconds: float = 10.0,
        mode: IntegrationMode = "synthetic_sandbox",
        client: httpx.AsyncClient | None = None,
    ) -> None:
        self._base_url = base_url.rstrip("/") if base_url else None
        self._timeout = timeout_seconds
        self.mode: IntegrationMode = mode
        self._external_client = client
        self._client: httpx.AsyncClient | None = client

    def _get_client(self) -> httpx.AsyncClient:
        if self._client is None:
            self._client = httpx.AsyncClient(timeout=httpx.Timeout(self._timeout))
        return self._client

    async def aclose(self) -> None:
        if self._client is not None and self._external_client is None:
            await self._client.aclose()
            self._client = None

    def list_tools(self) -> list[dict[str, object]]:
        return list(PHASE6_TOOL_CATALOG)

    async def fetch_student_bundle(
        self,
        *,
        student_id: str,
        bearer_token: str,
        recipient_verified: bool,
    ) -> GatewayResult:
        if not recipient_verified:
            raise AuthorizationError(
                "VERIFICATION_REQUIRED",
                "Recipient authorization must be verified before retrieving student fee records.",
            )
        if self.mode == "synthetic_sandbox":
            return GatewayResult(
                mode="synthetic_sandbox",
                data={
                    "studentId": student_id,
                    "displayName": "Aarav Sharma (Synthetic)",
                    "feeSummary": {"remainingPaise": 1250000, "overduePaise": 500000},
                },
            )
        if not self._base_url:
            raise ProviderUnavailableError(
                "certidesk_gateway",
                "authorized_integration",
                "CERTIDESK_BASE_URL is not configured. Silent fallback to synthetic data is disabled.",
            )
        url = f"{self._base_url}/api/su/voice-ai/integration/students/{student_id}"
        try:
            res = await self._get_client().get(
                url, headers={"Authorization": f"Bearer {bearer_token}"}
            )
            res.raise_for_status()
            payload = res.json()
        except httpx.TimeoutException as exc:
            raise ProviderUnavailableError(
                "certidesk_gateway",
                "authorized_integration",
                "Integration gateway timed out (no synthetic fallback).",
            ) from exc
        except httpx.HTTPStatusError as exc:
            raise ProviderUnavailableError(
                "certidesk_gateway",
                "authorized_integration",
                f"Gateway returned HTTP {exc.response.status_code}.",
            ) from exc
        except httpx.HTTPError as exc:
            raise ProviderUnavailableError(
                "certidesk_gateway", "authorized_integration", type(exc).__name__
            ) from exc
        return GatewayResult(
            mode="authorized_integration",
            data=dict(payload.get("data") or {}),
        )

    async def propose_action(
        self,
        *,
        student_id: str,
        action_type: str,
        proposed_values: dict[str, Any],
        bearer_token: str,
        idempotency_key: str | None = None,
        conversation_id: str | None = None,
    ) -> GatewayResult:
        if self.mode == "synthetic_sandbox":
            return GatewayResult(
                mode="synthetic_sandbox",
                data={
                    "reviewStatus": "pending",
                    "actionType": action_type,
                    "studentId": student_id,
                    "proposedValues": proposed_values,
                    "idempotencyKey": idempotency_key,
                    "feeMutationApplied": False,
                },
            )
        if not self._base_url:
            raise ProviderUnavailableError(
                "certidesk_gateway",
                "authorized_integration",
                "CERTIDESK_BASE_URL is not configured.",
            )
        url = f"{self._base_url}/api/su/voice-ai/integration/actions"
        try:
            res = await self._get_client().post(
                url,
                headers={
                    "Authorization": f"Bearer {bearer_token}",
                    "Content-Type": "application/json",
                },
                json={
                    "studentId": student_id,
                    "conversationId": conversation_id,
                    "actionType": action_type,
                    "proposedValues": proposed_values,
                    "idempotencyKey": idempotency_key,
                },
            )
            res.raise_for_status()
            payload = res.json()
        except httpx.HTTPError as exc:
            raise ProviderUnavailableError(
                "certidesk_gateway", "authorized_integration", type(exc).__name__
            ) from exc
        return GatewayResult(
            mode="authorized_integration",
            data=dict(payload.get("data") or {}),
        )
