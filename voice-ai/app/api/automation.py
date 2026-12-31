"""Authenticated Phase 08 Fee Reminder Automation REST APIs (sandbox only)."""

from __future__ import annotations

from fastapi import APIRouter, Depends, status

from app.api.deps import get_automation_engine
from app.core.security import get_current_principal
from app.models.auth import AuthenticatedPrincipal
from app.models.automation import (
    CampaignActionRequest,
    CreateAutomationRuleRequest,
    CreateCampaignRequest,
    CreatePromiseRequest,
    PaymentRevalidationRequest,
    ProcessOutcomeRequest,
)
from app.services.automation.engine import FeeAutomationEngine

router = APIRouter(prefix="/api/v1/automation", tags=["automation"])


@router.get("/overview")
async def get_overview(
    principal: AuthenticatedPrincipal = Depends(get_current_principal),
    engine: FeeAutomationEngine = Depends(get_automation_engine),
) -> dict[str, object]:
    return {"ok": True, "data": engine.get_overview(principal).model_dump(mode="json")}


@router.post("/emergency-stop")
async def set_emergency_stop(
    active: bool,
    principal: AuthenticatedPrincipal = Depends(get_current_principal),
    engine: FeeAutomationEngine = Depends(get_automation_engine),
) -> dict[str, object]:
    return {"ok": True, "data": engine.set_emergency_stop(principal, active)}


@router.get("/rules")
async def list_rules(
    principal: AuthenticatedPrincipal = Depends(get_current_principal),
    engine: FeeAutomationEngine = Depends(get_automation_engine),
) -> dict[str, object]:
    return {"ok": True, "data": [r.model_dump(mode="json") for r in engine.list_rules(principal)]}


@router.post("/rules", status_code=status.HTTP_201_CREATED)
async def create_rule(
    payload: CreateAutomationRuleRequest,
    principal: AuthenticatedPrincipal = Depends(get_current_principal),
    engine: FeeAutomationEngine = Depends(get_automation_engine),
) -> dict[str, object]:
    return {"ok": True, "data": engine.create_rule(principal, payload).model_dump(mode="json")}


@router.post("/rules/validate")
async def validate_rules(
    principal: AuthenticatedPrincipal = Depends(get_current_principal),
    engine: FeeAutomationEngine = Depends(get_automation_engine),
) -> dict[str, object]:
    return {"ok": True, "data": engine.validate_rules(principal)}


@router.get("/campaigns")
async def list_campaigns(
    principal: AuthenticatedPrincipal = Depends(get_current_principal),
    engine: FeeAutomationEngine = Depends(get_automation_engine),
) -> dict[str, object]:
    return {
        "ok": True,
        "data": [c.model_dump(mode="json") for c in engine.list_campaigns(principal)],
    }


@router.post("/campaigns", status_code=status.HTTP_201_CREATED)
async def create_campaign(
    payload: CreateCampaignRequest,
    principal: AuthenticatedPrincipal = Depends(get_current_principal),
    engine: FeeAutomationEngine = Depends(get_automation_engine),
) -> dict[str, object]:
    return {"ok": True, "data": engine.create_campaign(principal, payload).model_dump(mode="json")}


@router.get("/campaigns/{campaign_id}/preview")
async def preview_campaign(
    campaign_id: str,
    principal: AuthenticatedPrincipal = Depends(get_current_principal),
    engine: FeeAutomationEngine = Depends(get_automation_engine),
) -> dict[str, object]:
    return {
        "ok": True,
        "data": engine.preview_campaign_eligibility(principal, campaign_id).model_dump(mode="json"),
    }


@router.post("/campaigns/{campaign_id}/action")
async def campaign_action(
    campaign_id: str,
    payload: CampaignActionRequest,
    principal: AuthenticatedPrincipal = Depends(get_current_principal),
    engine: FeeAutomationEngine = Depends(get_automation_engine),
) -> dict[str, object]:
    camp = engine.apply_campaign_action(principal, campaign_id, payload)
    return {"ok": True, "data": camp.model_dump(mode="json")}


@router.get("/jobs")
async def list_jobs(
    principal: AuthenticatedPrincipal = Depends(get_current_principal),
    engine: FeeAutomationEngine = Depends(get_automation_engine),
) -> dict[str, object]:
    return {"ok": True, "data": [j.model_dump(mode="json") for j in engine.list_jobs(principal)]}


@router.post("/payments/revalidate")
async def revalidate_payment(
    payload: PaymentRevalidationRequest,
    principal: AuthenticatedPrincipal = Depends(get_current_principal),
    engine: FeeAutomationEngine = Depends(get_automation_engine),
) -> dict[str, object]:
    return {"ok": True, "data": engine.revalidate_payment(principal, payload)}


@router.get("/promises")
async def list_promises(
    principal: AuthenticatedPrincipal = Depends(get_current_principal),
    engine: FeeAutomationEngine = Depends(get_automation_engine),
) -> dict[str, object]:
    return {
        "ok": True,
        "data": [p.model_dump(mode="json") for p in engine.list_promises(principal)],
    }


@router.post("/promises", status_code=status.HTTP_201_CREATED)
async def create_promise(
    payload: CreatePromiseRequest,
    principal: AuthenticatedPrincipal = Depends(get_current_principal),
    engine: FeeAutomationEngine = Depends(get_automation_engine),
) -> dict[str, object]:
    return {"ok": True, "data": engine.create_promise(principal, payload).model_dump(mode="json")}


@router.post("/outcomes/process")
async def process_outcome(
    payload: ProcessOutcomeRequest,
    principal: AuthenticatedPrincipal = Depends(get_current_principal),
    engine: FeeAutomationEngine = Depends(get_automation_engine),
) -> dict[str, object]:
    return {"ok": True, "data": engine.process_outcome(principal, payload)}


@router.get("/notifications")
async def list_notifications(
    principal: AuthenticatedPrincipal = Depends(get_current_principal),
    engine: FeeAutomationEngine = Depends(get_automation_engine),
) -> dict[str, object]:
    return {
        "ok": True,
        "data": [n.model_dump(mode="json") for n in engine.list_notifications(principal)],
    }
