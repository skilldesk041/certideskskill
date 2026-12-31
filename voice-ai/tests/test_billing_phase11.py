"""Phase 11 E2E billing tests: accounts, reservations, budgets, concurrency, pricing, invoices."""

from __future__ import annotations

import asyncio

import pytest
from app.billing.engine import MultiTenantBillingEngine
from app.billing.models import PricingVersion
from app.core.config import Settings
from app.core.exceptions import ConflictError
from app.core.security import create_dev_token
from app.main import create_app
from fastapi.testclient import TestClient


@pytest.mark.asyncio
async def test_atomic_concurrent_reservations_prevent_double_spend() -> None:
    engine = MultiTenantBillingEngine()
    await engine.get_or_create_account(
        "inst_a",
        initial_credits_paise=1000,
        daily_budget_paise=2000,
        monthly_budget_paise=5000,
    )

    # Two concurrent ₹6 (600 paise) reservations against ₹10 (1000 paise) balance
    results = await asyncio.gather(
        engine.reserve_credits(
            institute_id="inst_a", session_id="s1", estimated_paise=600, actor_uid="u1"
        ),
        engine.reserve_credits(
            institute_id="inst_a", session_id="s2", estimated_paise=600, actor_uid="u1"
        ),
        return_exceptions=True,
    )
    succeeded = [r for r in results if not isinstance(r, BaseException)]
    failed = [r for r in results if isinstance(r, ConflictError)]
    assert len(succeeded) == 1
    assert len(failed) == 1
    assert failed[0].code == "INSUFFICIENT_SERVICE_CREDITS"

    # Partial settle releases unused credits back to available balance
    res = succeeded[0]
    assert not isinstance(res, BaseException)
    settled = await engine.settle_reservation(
        reservation_id=res.reservation_id, actual_paise=250, actor_uid="u1"
    )
    assert settled.settled_paise == 250
    assert settled.released_paise == 350

    acc = engine.get_account("inst_a", caller_institute_id="inst_a", is_super_admin=False)
    assert acc.available_credits_paise == 750
    assert acc.reserved_credits_paise == 0
    assert acc.consumed_daily_paise == 250


def test_billing_api_isolation_pricing_immutability_and_invoice() -> None:
    dev_secret = "phase11-dev-secret-key-32-bytes!"
    settings = Settings(
        voice_ai_env="test",
        voice_ai_dev_auth_enabled=True,
        voice_ai_dev_auth_secret=dev_secret,
    )
    su = create_dev_token({"uid": "su_1", "role": "super_admin"}, dev_secret)
    inst_a = create_dev_token(
        {"uid": "adm_a", "role": "institute_admin", "instituteId": "inst_a"}, dev_secret
    )
    inst_b = create_dev_token(
        {"uid": "adm_b", "role": "institute_admin", "instituteId": "inst_b"}, dev_secret
    )
    h_su = {"Authorization": f"Bearer {su}"}
    h_a = {"Authorization": f"Bearer {inst_a}"}
    h_b = {"Authorization": f"Bearer {inst_b}"}

    with TestClient(create_app(settings)) as client:
        assert client.get("/api/v1/billing/pricing").status_code == 401

        # Provision inst_a account with ₹50 (5000 paise)
        acc = client.post(
            "/api/v1/billing/accounts",
            headers=h_a,
            json={
                "institute_id": "inst_a",
                "initial_credits_paise": 5000,
                "daily_budget_paise": 3000,
                "monthly_budget_paise": 10000,
            },
        )
        assert acc.status_code == 201

        # Cross-tenant access blocked
        assert client.get("/api/v1/billing/account/inst_a", headers=h_b).status_code == 403

        # Only Super Admin can publish pricing
        assert (
            client.post(
                "/api/v1/billing/pricing",
                headers=h_a,
                json={"version_id": "v2", "label": "Unauthorized"},
            ).status_code
            == 403
        )
        assert (
            client.post(
                "/api/v1/billing/pricing",
                headers=h_su,
                json={"version_id": "v1-sandbox", "label": "Overwrite"},
            ).status_code
            == 409
        )

        # Daily budget enforcement blocks excess reservation
        over_budget = client.post(
            "/api/v1/billing/reservations",
            headers=h_a,
            json={"session_id": "s_big", "estimated_paise": 4000},
        )
        assert over_budget.status_code == 409
        assert over_budget.json()["error"]["code"] == "DAILY_BUDGET_EXCEEDED"

        # Sandbox invoice calculation (₹1,000 @ 0% tax = ₹1,000)
        inv = client.post(
            "/api/v1/billing/invoices",
            headers=h_a,
            json={
                "description": "Sandbox AI Credit Statement",
                "taxable_amount_paise": 100000,
                "tax_rate_bps": 0,
            },
        )
        assert inv.status_code == 201
        assert inv.json()["data"]["is_sandbox"] is True
        assert inv.json()["data"]["total_amount_paise"] == 100000

        # Super Admin profitability separates prepaid credits from settled usage
        prof = client.get("/api/v1/billing/profitability", headers=h_su)
        assert prof.status_code == 200
        assert prof.json()["data"]["unsettled_prepaid_credits_paise"] == 5000
        assert prof.json()["data"]["settled_usage_paise"] == 0
