"""Authenticated Multi-Tenant AI Billing, Credits, Pricing & Invoice REST endpoints."""

from __future__ import annotations

from fastapi import APIRouter, Depends, Request, status
from pydantic import BaseModel, Field

from app.billing.engine import MultiTenantBillingEngine
from app.billing.models import PricingVersion
from app.core.exceptions import AuthorizationError
from app.core.security import get_current_principal
from app.models.auth import AuthenticatedPrincipal

router = APIRouter(prefix="/api/v1/billing", tags=["billing"])


def get_billing_engine(request: Request) -> MultiTenantBillingEngine:
    return request.app.state.billing  # type: ignore[no-any-return]


class ProvisionAccountBody(BaseModel):
    institute_id: str = Field(..., min_length=1, max_length=128)
    initial_credits_paise: int = Field(default=0, ge=0)
    daily_budget_paise: int = Field(default=10000, ge=0)
    monthly_budget_paise: int = Field(default=100000, ge=0)


class ReserveCreditsBody(BaseModel):
    session_id: str = Field(..., min_length=1, max_length=64)
    estimated_paise: int = Field(..., gt=0)
    idempotency_key: str | None = Field(default=None, max_length=128)


class SettleBody(BaseModel):
    actual_paise: int = Field(..., ge=0)


class IssueInvoiceBody(BaseModel):
    description: str = Field(..., min_length=1, max_length=200)
    taxable_amount_paise: int = Field(..., ge=0)
    tax_rate_bps: int = Field(default=0, ge=0, le=5000)


@router.post("/accounts", status_code=status.HTTP_201_CREATED)
async def provision_account(
    payload: ProvisionAccountBody,
    engine: MultiTenantBillingEngine = Depends(get_billing_engine),
    principal: AuthenticatedPrincipal = Depends(get_current_principal),
) -> dict[str, object]:
    if not principal.is_super_admin() and principal.institute_id != payload.institute_id:
        raise AuthorizationError("CROSS_TENANT_ACCESS_DENIED", "Unauthorized institute.")
    acc = await engine.get_or_create_account(
        payload.institute_id,
        initial_credits_paise=payload.initial_credits_paise,
        actor_uid=principal.uid,
        daily_budget_paise=payload.daily_budget_paise,
        monthly_budget_paise=payload.monthly_budget_paise,
    )
    return {"ok": True, "data": acc.model_dump(mode="json")}


@router.get("/account/{institute_id}")
async def get_account(
    institute_id: str,
    engine: MultiTenantBillingEngine = Depends(get_billing_engine),
    principal: AuthenticatedPrincipal = Depends(get_current_principal),
) -> dict[str, object]:
    acc = engine.get_account(
        institute_id,
        caller_institute_id=principal.institute_id,
        is_super_admin=principal.is_super_admin(),
    )
    return {"ok": True, "data": acc.model_dump(mode="json")}


@router.post("/reservations", status_code=status.HTTP_201_CREATED)
async def reserve_credits(
    payload: ReserveCreditsBody,
    engine: MultiTenantBillingEngine = Depends(get_billing_engine),
    principal: AuthenticatedPrincipal = Depends(get_current_principal),
) -> dict[str, object]:
    res = await engine.reserve_credits(
        institute_id=principal.institute_id or "platform",
        session_id=payload.session_id,
        estimated_paise=payload.estimated_paise,
        actor_uid=principal.uid,
        idempotency_key=payload.idempotency_key,
    )
    return {"ok": True, "data": res.model_dump(mode="json")}


@router.post("/reservations/{reservation_id}/settle")
async def settle_reservation(
    reservation_id: str,
    payload: SettleBody,
    engine: MultiTenantBillingEngine = Depends(get_billing_engine),
    principal: AuthenticatedPrincipal = Depends(get_current_principal),
) -> dict[str, object]:
    res = await engine.settle_reservation(
        reservation_id=reservation_id,
        actual_paise=payload.actual_paise,
        actor_uid=principal.uid,
    )
    return {"ok": True, "data": res.model_dump(mode="json")}


@router.post("/reservations/{reservation_id}/release")
async def release_reservation(
    reservation_id: str,
    engine: MultiTenantBillingEngine = Depends(get_billing_engine),
    principal: AuthenticatedPrincipal = Depends(get_current_principal),
) -> dict[str, object]:
    res = await engine.release_reservation(
        reservation_id=reservation_id,
        actor_uid=principal.uid,
    )
    return {"ok": True, "data": res.model_dump(mode="json")}


@router.get("/ledger")
async def get_ledger(
    engine: MultiTenantBillingEngine = Depends(get_billing_engine),
    principal: AuthenticatedPrincipal = Depends(get_current_principal),
) -> dict[str, object]:
    entries = engine.list_ledger(
        institute_id=principal.institute_id,
        is_super_admin=principal.is_super_admin(),
    )
    return {"ok": True, "data": {"entries": [e.model_dump(mode="json") for e in entries]}}


@router.get("/pricing")
async def list_pricing(
    engine: MultiTenantBillingEngine = Depends(get_billing_engine),
    _principal: AuthenticatedPrincipal = Depends(get_current_principal),
) -> dict[str, object]:
    return {
        "ok": True,
        "data": {"versions": [v.model_dump(mode="json") for v in engine.list_pricing_versions()]},
    }


@router.post("/pricing", status_code=status.HTTP_201_CREATED)
async def publish_pricing(
    payload: PricingVersion,
    engine: MultiTenantBillingEngine = Depends(get_billing_engine),
    principal: AuthenticatedPrincipal = Depends(get_current_principal),
) -> dict[str, object]:
    if not principal.is_super_admin():
        raise AuthorizationError("SUPER_ADMIN_REQUIRED", "Only Super Admin can publish pricing.")
    version = engine.publish_pricing_version(payload)
    return {"ok": True, "data": version.model_dump(mode="json")}


@router.get("/invoices")
async def list_invoices(
    engine: MultiTenantBillingEngine = Depends(get_billing_engine),
    principal: AuthenticatedPrincipal = Depends(get_current_principal),
) -> dict[str, object]:
    items = engine.list_invoices(
        institute_id=principal.institute_id,
        is_super_admin=principal.is_super_admin(),
    )
    return {"ok": True, "data": {"invoices": [i.model_dump(mode="json") for i in items]}}


@router.post("/invoices", status_code=status.HTTP_201_CREATED)
async def issue_invoice(
    payload: IssueInvoiceBody,
    engine: MultiTenantBillingEngine = Depends(get_billing_engine),
    principal: AuthenticatedPrincipal = Depends(get_current_principal),
) -> dict[str, object]:
    inv = engine.issue_sandbox_invoice(
        institute_id=principal.institute_id or "platform",
        description=payload.description,
        taxable_amount_paise=payload.taxable_amount_paise,
        tax_rate_bps=payload.tax_rate_bps,
    )
    return {"ok": True, "data": inv.model_dump(mode="json")}


@router.get("/profitability")
async def profitability(
    engine: MultiTenantBillingEngine = Depends(get_billing_engine),
    principal: AuthenticatedPrincipal = Depends(get_current_principal),
) -> dict[str, object]:
    if not principal.is_super_admin():
        raise AuthorizationError("SUPER_ADMIN_REQUIRED", "Super Admin authorization required.")
    return {"ok": True, "data": engine.profitability_snapshot()}
