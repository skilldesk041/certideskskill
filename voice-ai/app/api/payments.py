"""Authenticated Smart Payment, Reconciliation, Receipt & Webhook REST endpoints."""

from __future__ import annotations

import json
from typing import Any

from fastapi import APIRouter, Depends, Header, Request, status
from pydantic import BaseModel, Field

from app.core.security import get_current_principal
from app.models.auth import AuthenticatedPrincipal
from app.payments.engine import PaymentReconciliationEngine

router = APIRouter(prefix="/api/v1/payments", tags=["payments"])


def get_payment_engine(request: Request) -> PaymentReconciliationEngine:
    return request.app.state.payments  # type: ignore[no-any-return]


class CreatePaymentRequestBody(BaseModel):
    student_ref: str = Field(..., min_length=1, max_length=64)
    authorized_payer_ref: str = Field(..., min_length=1, max_length=64)
    verified_outstanding_paise: int = Field(..., ge=0)
    requested_amount_paise: int = Field(..., gt=0)
    currency: str = Field(default="INR", max_length=8)
    installment_refs: list[str] = Field(default_factory=list)
    provider: str = Field(default="sandbox", max_length=32)
    conversation_id: str | None = Field(default=None, max_length=64)
    promise_id: str | None = Field(default=None, max_length=64)
    followup_id: str | None = Field(default=None, max_length=64)
    idempotency_key: str | None = Field(default=None, max_length=128)


@router.get("/providers")
async def list_payment_providers(
    engine: PaymentReconciliationEngine = Depends(get_payment_engine),
    _principal: AuthenticatedPrincipal = Depends(get_current_principal),
) -> dict[str, object]:
    reports: dict[str, dict[str, object]] = {}
    for name, adapter in engine.providers.items():
        reports[name] = await adapter.health_check()
    return {"ok": True, "data": {"providers": reports}}


@router.get("/summary")
async def payment_summary(
    engine: PaymentReconciliationEngine = Depends(get_payment_engine),
    principal: AuthenticatedPrincipal = Depends(get_current_principal),
) -> dict[str, object]:
    return {
        "ok": True,
        "data": engine.summary_snapshot(
            institute_id=principal.institute_id,
            is_super_admin=principal.is_super_admin(),
        ),
    }


@router.post("/requests", status_code=status.HTTP_201_CREATED)
async def create_request(
    payload: CreatePaymentRequestBody,
    engine: PaymentReconciliationEngine = Depends(get_payment_engine),
    principal: AuthenticatedPrincipal = Depends(get_current_principal),
) -> dict[str, object]:
    record = await engine.create_payment_request(
        institute_id=principal.institute_id or "platform",
        **payload.model_dump(),
    )
    return {"ok": True, "data": record.model_dump(mode="json")}


@router.get("/requests/{request_id}")
async def get_request(
    request_id: str,
    engine: PaymentReconciliationEngine = Depends(get_payment_engine),
    principal: AuthenticatedPrincipal = Depends(get_current_principal),
) -> dict[str, object]:
    record = engine.get_request(
        request_id,
        institute_id=principal.institute_id,
        is_super_admin=principal.is_super_admin(),
    )
    return {"ok": True, "data": record.model_dump(mode="json")}


@router.post("/requests/{request_id}/approve")
async def approve_request(
    request_id: str,
    engine: PaymentReconciliationEngine = Depends(get_payment_engine),
    principal: AuthenticatedPrincipal = Depends(get_current_principal),
) -> dict[str, object]:
    record = await engine.approve_request(
        request_id=request_id,
        institute_id=principal.institute_id,
        is_super_admin=principal.is_super_admin(),
    )
    return {"ok": True, "data": record.model_dump(mode="json")}


@router.post("/requests/{request_id}/link")
async def create_link(
    request_id: str,
    engine: PaymentReconciliationEngine = Depends(get_payment_engine),
    principal: AuthenticatedPrincipal = Depends(get_current_principal),
) -> dict[str, object]:
    record = await engine.create_link(
        request_id=request_id,
        institute_id=principal.institute_id,
        is_super_admin=principal.is_super_admin(),
    )
    return {"ok": True, "data": record.model_dump(mode="json")}


@router.post("/requests/{request_id}/cancel")
async def cancel_request(
    request_id: str,
    engine: PaymentReconciliationEngine = Depends(get_payment_engine),
    principal: AuthenticatedPrincipal = Depends(get_current_principal),
) -> dict[str, object]:
    record = await engine.cancel_request(
        request_id=request_id,
        institute_id=principal.institute_id,
        is_super_admin=principal.is_super_admin(),
    )
    return {"ok": True, "data": record.model_dump(mode="json")}


@router.get("/receipts")
async def list_receipts(
    engine: PaymentReconciliationEngine = Depends(get_payment_engine),
    principal: AuthenticatedPrincipal = Depends(get_current_principal),
) -> dict[str, object]:
    receipts = engine.list_receipts(
        institute_id=principal.institute_id,
        is_super_admin=principal.is_super_admin(),
    )
    return {"ok": True, "data": {"receipts": [r.model_dump(mode="json") for r in receipts]}}


@router.post("/webhooks/{provider}")
async def handle_payment_webhook(
    provider: str,
    request: Request,
    x_webhook_signature: str | None = Header(default=None),
    engine: PaymentReconciliationEngine = Depends(get_payment_engine),
) -> dict[str, object]:
    raw_body = await request.body()
    payload: dict[str, Any] = json.loads(raw_body.decode("utf-8")) if raw_body else {}
    result = await engine.process_verified_payment_webhook(
        raw_body=raw_body,
        signature=x_webhook_signature,
        event_id=str(payload.get("event_id", "")),
        request_id=str(payload.get("request_id", "")),
        provider_txn_ref=str(payload.get("provider_txn_ref", "")),
        amount_paise=int(payload.get("amount_paise", 0)),
        currency=str(payload.get("currency", "INR")),
        payment_method=str(payload.get("payment_method", "sandbox_upi")),
        provider=provider,
    )
    return {"ok": True, "data": result}
