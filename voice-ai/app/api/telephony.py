"""Authenticated Telephony Gateway REST API & verified webhook endpoints."""

from __future__ import annotations

import json
from typing import Any

from fastapi import APIRouter, Depends, Header, Request, status
from pydantic import BaseModel, Field

from app.core.security import get_current_principal
from app.models.auth import AuthenticatedPrincipal
from app.telephony.gateway import TelephonyGateway
from app.telephony.models import CallEligibilityInput

router = APIRouter(prefix="/api/v1/telephony", tags=["telephony"])


def get_gateway(request: Request) -> TelephonyGateway:
    return request.app.state.telephony  # type: ignore[no-any-return]


class SandboxCallRequest(BaseModel):
    recipient_ref: str = Field(..., min_length=1, max_length=64)
    contact: str = Field(default="SYNTHETIC-0001", min_length=4, max_length=32)
    direction: str = Field(default="outbound", pattern="^(outbound|inbound)$")
    provider: str = Field(default="sandbox", max_length=32)
    idempotency_key: str | None = Field(default=None, max_length=128)
    simulate_outcome: str = Field(default="completed", max_length=32)


class EmergencyStopRequest(BaseModel):
    scope: str = Field(default="global", pattern="^(global|institute|provider)$")
    target_id: str | None = Field(default=None, max_length=128)
    reason: str = Field(default="Manual emergency stop.", max_length=256)


@router.get("/providers")
async def list_providers(
    gateway: TelephonyGateway = Depends(get_gateway),
    _principal: AuthenticatedPrincipal = Depends(get_current_principal),
) -> dict[str, object]:
    reports: dict[str, dict[str, object]] = {}
    for name, adapter in gateway.providers.items():
        reports[name] = await adapter.health_check()
    return {"ok": True, "data": {"providers": reports}}


@router.get("/capabilities")
async def telephony_capabilities(
    gateway: TelephonyGateway = Depends(get_gateway),
    _principal: AuthenticatedPrincipal = Depends(get_current_principal),
) -> dict[str, object]:
    return {
        "ok": True,
        "data": {
            "sandbox_only": True,
            "outbound_real_calls_enabled": False,
            "recording_enabled": False,
            "codecs": ["pcm16", "mulaw", "alaw"],
            "sample_rates_hz": [8000, 16000],
            "providers": {
                name: adapter.capabilities.model_dump()
                for name, adapter in gateway.providers.items()
            },
        },
    }


@router.get("/health")
async def telephony_health(
    gateway: TelephonyGateway = Depends(get_gateway),
    _principal: AuthenticatedPrincipal = Depends(get_current_principal),
) -> dict[str, object]:
    return {"ok": True, "data": gateway.metrics_snapshot()}


@router.post("/sandbox/test")
async def test_sandbox_connection(
    gateway: TelephonyGateway = Depends(get_gateway),
    _principal: AuthenticatedPrincipal = Depends(get_current_principal),
) -> dict[str, object]:
    return {"ok": True, "data": await gateway.providers["sandbox"].health_check()}


@router.post("/eligibility/preview")
async def preview_eligibility(
    payload: CallEligibilityInput,
    gateway: TelephonyGateway = Depends(get_gateway),
    _principal: AuthenticatedPrincipal = Depends(get_current_principal),
) -> dict[str, object]:
    return {"ok": True, "data": gateway.preview_eligibility(payload).model_dump()}


@router.post("/sandbox/calls", status_code=status.HTTP_201_CREATED)
async def create_sandbox_call(
    payload: SandboxCallRequest,
    gateway: TelephonyGateway = Depends(get_gateway),
    principal: AuthenticatedPrincipal = Depends(get_current_principal),
) -> dict[str, object]:
    record = await gateway.create_sandbox_call(
        institute_id=principal.institute_id or "platform",
        owner_uid=principal.uid,
        recipient_ref=payload.recipient_ref,
        contact=payload.contact,
        direction=payload.direction,
        provider_name=payload.provider,
        idempotency_key=payload.idempotency_key,
        simulate_outcome=payload.simulate_outcome,
    )
    return {"ok": True, "data": record.model_dump(mode="json")}


@router.get("/calls")
async def list_calls(
    gateway: TelephonyGateway = Depends(get_gateway),
    principal: AuthenticatedPrincipal = Depends(get_current_principal),
) -> dict[str, object]:
    records = gateway.list_calls(
        institute_id=principal.institute_id,
        is_super_admin=principal.is_super_admin(),
    )
    return {"ok": True, "data": {"calls": [r.model_dump(mode="json") for r in records]}}


@router.get("/calls/{call_id}")
async def get_call(
    call_id: str,
    gateway: TelephonyGateway = Depends(get_gateway),
    principal: AuthenticatedPrincipal = Depends(get_current_principal),
) -> dict[str, object]:
    record = gateway.get_call(
        call_id=call_id,
        institute_id=principal.institute_id,
        is_super_admin=principal.is_super_admin(),
    )
    return {"ok": True, "data": record.model_dump(mode="json")}


@router.delete("/calls/{call_id}")
async def cancel_call(
    call_id: str,
    gateway: TelephonyGateway = Depends(get_gateway),
    principal: AuthenticatedPrincipal = Depends(get_current_principal),
) -> dict[str, object]:
    record = await gateway.cancel_call(
        call_id=call_id,
        institute_id=principal.institute_id,
        is_super_admin=principal.is_super_admin(),
    )
    return {"ok": True, "data": record.model_dump(mode="json")}


@router.get("/metrics")
async def telephony_metrics(
    gateway: TelephonyGateway = Depends(get_gateway),
    _principal: AuthenticatedPrincipal = Depends(get_current_principal),
) -> dict[str, object]:
    return {"ok": True, "data": gateway.metrics_snapshot()}


@router.get("/usage")
async def telephony_usage(
    gateway: TelephonyGateway = Depends(get_gateway),
    principal: AuthenticatedPrincipal = Depends(get_current_principal),
) -> dict[str, object]:
    calls = gateway.list_calls(
        institute_id=principal.institute_id,
        is_super_admin=principal.is_super_admin(),
        limit=500,
    )
    total_connected = sum(c.cost.connected_duration_s for c in calls)
    total_est_cost = sum(c.cost.estimated_total_usd for c in calls)
    return {
        "ok": True,
        "data": {
            "sandbox_calls_count": len(calls),
            "total_connected_seconds": round(total_connected, 2),
            "estimated_total_usd": round(total_est_cost, 6),
            "cost_is_estimate": True,
        },
    }


@router.get("/compliance")
async def compliance_status(
    gateway: TelephonyGateway = Depends(get_gateway),
    _principal: AuthenticatedPrincipal = Depends(get_current_principal),
) -> dict[str, object]:
    checklist = [c.model_dump() for c in gateway.compliance_checklist]
    all_verified = all(c.verified for c in gateway.compliance_checklist)
    return {
        "ok": True,
        "data": {
            "production_ready": all_verified and gateway.auth_gateway.global_outbound_enabled,
            "checklist": checklist,
        },
    }


@router.post("/emergency-stop")
async def emergency_stop(
    payload: EmergencyStopRequest,
    gateway: TelephonyGateway = Depends(get_gateway),
    _principal: AuthenticatedPrincipal = Depends(get_current_principal),
) -> dict[str, object]:
    result = await gateway.trigger_emergency_stop(
        scope=payload.scope,
        target_id=payload.target_id,
        reason=payload.reason,
    )
    return {"ok": True, "data": result}


@router.post("/webhooks/{provider}")
async def handle_webhook(
    provider: str,
    request: Request,
    x_webhook_signature: str | None = Header(default=None),
    x_webhook_timestamp: str | None = Header(default=None),
    x_webhook_event_id: str | None = Header(default=None),
    gateway: TelephonyGateway = Depends(get_gateway),
) -> dict[str, object]:
    raw_body = await request.body()
    try:
        payload: dict[str, Any] = json.loads(raw_body.decode("utf-8")) if raw_body else {}
    except Exception:
        payload = {}
    result = await gateway.process_verified_webhook(
        provider=provider,
        raw_body=raw_body,
        signature=x_webhook_signature,
        timestamp=x_webhook_timestamp,
        event_id=x_webhook_event_id,
        payload=payload,
    )
    return {"ok": True, "data": result}
