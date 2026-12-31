"""Phase 6 CertiDesk integration gateway and tool catalog tests."""

from __future__ import annotations

import httpx
import pytest
from app.core.exceptions import AuthorizationError, ProviderUnavailableError
from app.services.integration.gateway import PHASE6_TOOL_CATALOG, CertiDeskIntegrationGateway


def test_phase6_tool_catalog_separates_read_and_proposal_tools() -> None:
    names = {str(t["name"]) for t in PHASE6_TOOL_CATALOG}
    expected = {
        "getStudentContext",
        "getVerifiedFeeStatus",
        "getOutstandingInstallments",
        "getLatestPaymentStatus",
        "getInstituteInformation",
        "getRecipientAuthorization",
        "getCommunicationConsent",
        "getExistingFollowUp",
        "getExistingPaymentPromise",
        "proposePaymentPromise",
        "proposeCallback",
        "proposeFeeDispute",
        "proposeHumanEscalation",
        "requestOptOut",
    }
    assert names == expected


async def test_gateway_blocks_unverified_recipient_fee_access() -> None:
    gw = CertiDeskIntegrationGateway(mode="synthetic_sandbox")
    with pytest.raises(AuthorizationError):
        await gw.fetch_student_bundle(
            student_id="STU_1",
            bearer_token="tok",
            recipient_verified=False,
        )


async def test_gateway_never_falls_back_silently_to_synthetic_on_failure() -> None:
    async def fail_handler(_request: httpx.Request) -> httpx.Response:
        return httpx.Response(503, json={"ok": False})

    async with httpx.AsyncClient(transport=httpx.MockTransport(fail_handler)) as client:
        gw = CertiDeskIntegrationGateway(
            base_url="http://localhost:3000",
            mode="authorized_integration",
            client=client,
        )
        with pytest.raises(ProviderUnavailableError):
            await gw.fetch_student_bundle(
                student_id="STU_1",
                bearer_token="tok",
                recipient_verified=True,
            )


async def test_gateway_proposes_action_without_mutating_fees() -> None:
    gw = CertiDeskIntegrationGateway(mode="synthetic_sandbox")
    res = await gw.propose_action(
        student_id="STU_1",
        action_type="payment_promise",
        proposed_values={"amountPaise": 500000, "promisedDate": "2027-01-10"},
        bearer_token="tok",
        idempotency_key="idem_1",
    )
    assert res.fee_mutation_applied is False
    assert res.mode == "synthetic_sandbox"
    assert res.data["reviewStatus"] == "pending"
