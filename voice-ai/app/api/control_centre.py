"""Authenticated Centralized AI Collection Centre REST endpoints (Phase 10)."""

from __future__ import annotations

from fastapi import APIRouter, Depends, Query, Request, Response, status
from pydantic import BaseModel, Field

from app.control_centre.models import IncidentSeverity, IncidentStatus
from app.control_centre.service import ControlCentreService, build_safe_csv
from app.core.security import get_current_principal
from app.models.auth import AuthenticatedPrincipal

router = APIRouter(prefix="/api/v1/control-centre", tags=["control-centre"])


def get_control_centre(request: Request) -> ControlCentreService:
    return request.app.state.control_centre  # type: ignore[no-any-return]


class CreateIncidentBody(BaseModel):
    severity: IncidentSeverity = IncidentSeverity.MEDIUM
    service: str = Field(..., min_length=1, max_length=64)
    title: str = Field(..., min_length=1, max_length=160)


class UpdateIncidentBody(BaseModel):
    status: IncidentStatus
    resolution_notes: str | None = Field(default=None, max_length=500)


@router.get("/overview")
async def control_centre_overview(
    request: Request,
    date_range: str = Query(default="30d"),
    environment: str = Query(default="sandbox"),
    principal: AuthenticatedPrincipal = Depends(get_current_principal),
    cc: ControlCentreService = Depends(get_control_centre),
) -> dict[str, object]:
    providers = request.app.state.providers
    telephony = request.app.state.telephony
    payments = request.app.state.payments

    is_sa = principal.is_super_admin()
    inst = principal.institute_id

    payment_summary = payments.summary_snapshot(institute_id=inst, is_super_admin=is_sa)
    telephony_metrics = telephony.metrics_snapshot()
    stt_metrics = await providers.stt_metrics.snapshot()
    tts_metrics = await providers.tts_manager.metrics.snapshot(providers.tts_manager.cache)
    incidents = cc.list_incidents(institute_id=inst, is_super_admin=is_sa)
    open_incidents = sum(1 for i in incidents if i.status != IncidentStatus.RESOLVED)

    return {
        "ok": True,
        "data": {
            "filters": {"date_range": date_range, "environment": environment},
            "financial": {
                "total_requested_paise": payment_summary["total_requested_paise"],
                "total_paid_paise": payment_summary["total_paid_paise"],
                "pending_requests": payment_summary["pending_requests"],
                "partially_paid_requests": payment_summary["partially_paid_requests"],
                "paid_requests": payment_summary["paid_requests"],
                "reconciliation_exceptions": payment_summary["reconciliation_exceptions"],
                "receipts_issued": payment_summary["receipts_issued"],
            },
            "telephony": telephony_metrics,
            "usage": {
                "stt": stt_metrics,
                "tts": tts_metrics,
            },
            "operations": {
                "open_incidents": open_incidents,
                "total_incidents": len(incidents),
                "audit_entries": len(cc.list_audit_logs(institute_id=inst, is_super_admin=is_sa)),
                "outbound_real_calls_enabled": False,
                "live_payments_enabled": False,
            },
        },
    }


@router.get("/health")
async def control_centre_health(
    request: Request,
    _principal: AuthenticatedPrincipal = Depends(get_current_principal),
) -> dict[str, object]:
    providers = request.app.state.providers
    settings = request.app.state.settings
    return {
        "ok": True,
        "data": {
            "voice_ai_backend": "healthy",
            "providers": await providers.status_report(),
            "telephony": request.app.state.telephony.metrics_snapshot(),
            "firebase": {
                "credentials_configured": settings.firebase_credentials_configured,
                "quota_metrics": "unavailable",
            },
        },
    }


@router.get("/incidents")
async def list_incidents(
    principal: AuthenticatedPrincipal = Depends(get_current_principal),
    cc: ControlCentreService = Depends(get_control_centre),
) -> dict[str, object]:
    items = cc.list_incidents(
        institute_id=principal.institute_id,
        is_super_admin=principal.is_super_admin(),
    )
    return {"ok": True, "data": {"incidents": [i.model_dump(mode="json") for i in items]}}


@router.post("/incidents", status_code=status.HTTP_201_CREATED)
async def create_incident(
    payload: CreateIncidentBody,
    principal: AuthenticatedPrincipal = Depends(get_current_principal),
    cc: ControlCentreService = Depends(get_control_centre),
) -> dict[str, object]:
    inst = principal.institute_id or "platform"
    record = cc.record_incident(
        institute_id=inst,
        severity=payload.severity,
        service=payload.service,
        title=payload.title,
    )
    cc.append_audit(
        institute_id=inst,
        actor_uid=principal.uid,
        actor_role=principal.role.value,
        action="INCIDENT_RECORDED",
        resource_ref=record.incident_id,
        summary={"service": record.service, "severity": record.severity.value},
    )
    return {"ok": True, "data": record.model_dump(mode="json")}


@router.post("/incidents/{incident_id}/status")
async def update_incident_status(
    incident_id: str,
    payload: UpdateIncidentBody,
    principal: AuthenticatedPrincipal = Depends(get_current_principal),
    cc: ControlCentreService = Depends(get_control_centre),
) -> dict[str, object]:
    record = cc.update_incident_status(
        incident_id=incident_id,
        status=payload.status,
        institute_id=principal.institute_id,
        is_super_admin=principal.is_super_admin(),
        resolution_notes=payload.resolution_notes,
    )
    cc.append_audit(
        institute_id=record.institute_id,
        actor_uid=principal.uid,
        actor_role=principal.role.value,
        action="INCIDENT_STATUS_UPDATED",
        resource_ref=record.incident_id,
        summary={"status": record.status.value},
    )
    return {"ok": True, "data": record.model_dump(mode="json")}


@router.get("/audit-logs")
async def list_audit_logs(
    principal: AuthenticatedPrincipal = Depends(get_current_principal),
    cc: ControlCentreService = Depends(get_control_centre),
) -> dict[str, object]:
    items = cc.list_audit_logs(
        institute_id=principal.institute_id,
        is_super_admin=principal.is_super_admin(),
    )
    return {"ok": True, "data": {"audit_logs": [a.model_dump(mode="json") for a in items]}}


@router.get("/reports/export")
async def export_report_csv(
    report_type: str = Query(default="incidents", pattern="^(incidents|audit|payments)$"),
    request: Request = None,  # type: ignore[assignment]
    principal: AuthenticatedPrincipal = Depends(get_current_principal),
    cc: ControlCentreService = Depends(get_control_centre),
) -> Response:
    is_sa = principal.is_super_admin()
    inst = principal.institute_id

    if report_type == "incidents":
        headers = ["incident_id", "severity", "service", "title", "status", "occurrences"]
        rows = [
            [i.incident_id, i.severity.value, i.service, i.title, i.status.value, i.occurrence_count]
            for i in cc.list_incidents(institute_id=inst, is_super_admin=is_sa)
        ]
    elif report_type == "audit":
        headers = ["audit_id", "action", "actor_role", "resource_ref", "outcome", "created_at"]
        rows = [
            [a.audit_id, a.action, a.actor_role, a.resource_ref, a.outcome, a.created_at.isoformat()]
            for a in cc.list_audit_logs(institute_id=inst, is_super_admin=is_sa)
        ]
    else:
        summary = request.app.state.payments.summary_snapshot(
            institute_id=inst, is_super_admin=is_sa
        )
        headers = ["request_id", "student_ref", "requested_paise", "paid_paise", "state"]
        rows = [
            [
                r["request_id"],
                r["student_ref"],
                r["requested_amount_paise"],
                r["paid_amount_paise"],
                r["state"],
            ]
            for r in summary["requests"]
        ]

    cc.append_audit(
        institute_id=inst or "platform",
        actor_uid=principal.uid,
        actor_role=principal.role.value,
        action="REPORT_EXPORTED",
        resource_ref=f"csv:{report_type}",
        summary={"row_count": len(rows)},
    )
    csv_text = build_safe_csv(headers, [list(r) for r in rows])
    return Response(
        content=csv_text,
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="certidesk-{report_type}.csv"'},
    )
