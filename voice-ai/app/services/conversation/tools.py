"""Typed, allowlisted secure tool calling framework (simulated fixtures only for Phase 3)."""

from __future__ import annotations

import asyncio
import time
import uuid
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, ValidationError

from app.models.conversation import ToolCallAudit


class SyntheticStudentRecord(BaseModel):
    model_config = ConfigDict(extra="forbid")
    student_ref: str
    institute_id: str
    display_name: str
    program_name: str
    pending_fee_inr: float
    due_date_iso: str
    currency: Literal["INR"] = "INR"
    installment_eligible: bool = True
    is_synthetic: Literal[True] = True


# Isolated synthetic test fixtures only. NEVER connected to production Firestore records.
SYNTHETIC_FIXTURES: dict[str, SyntheticStudentRecord] = {
    "STU-DEMO-001": SyntheticStudentRecord(
        student_ref="STU-DEMO-001",
        institute_id="inst_alpha",
        display_name="Aarav Sharma (Synthetic)",
        program_name="Full Stack Development Diploma",
        pending_fee_inr=12500.0,
        due_date_iso="2027-01-15",
    ),
    "STU-DEMO-002": SyntheticStudentRecord(
        student_ref="STU-DEMO-002",
        institute_id="inst_beta",
        display_name="Priya Verma (Synthetic)",
        program_name="Data Analytics Certificate",
        pending_fee_inr=8000.0,
        due_date_iso="2027-01-20",
    ),
}


@dataclass
class ToolExecutionContext:
    session_id: str
    institute_id: str
    actor_uid: str
    is_super_admin: bool
    recipient_verified: bool
    student_ref: str = "STU-DEMO-001"
    idempotency_key: str | None = None
    timeout_seconds: float = 5.0


# --- Tool Input / Output Schemas ---


class EmptyToolInput(BaseModel):
    model_config = ConfigDict(extra="forbid")


class StudentRefInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    student_ref: str = Field(min_length=1, max_length=64)


class VerifyRecipientInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    confirmed: bool
    verification_note: str | None = Field(default=None, max_length=120)


class ProposePaymentPromiseInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    promised_date_iso: str | None = Field(default=None, max_length=32)
    amount_inr: float | None = Field(default=None, gt=0, le=10000000)
    payment_method: str | None = Field(default=None, max_length=32)
    note: str | None = Field(default=None, max_length=200)


class ProposeCallbackInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    preferred_date_iso: str | None = Field(default=None, max_length=32)
    preferred_time: str | None = Field(default=None, max_length=16)
    reason: str | None = Field(default=None, max_length=200)


class RequestPaymentLinkInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    student_ref: str = Field(min_length=1, max_length=64)
    channel: Literal["whatsapp", "sms", "email"] = "whatsapp"


class RequestHumanSupportInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    category: Literal["dispute", "financial_difficulty", "human_request", "other"] = "human_request"
    reason: str = Field(min_length=1, max_length=240)


class RequestOptOutInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    reason: str | None = Field(default="recipient_requested_opt_out", max_length=200)


class SimulatedToolOutput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    execution_mode: Literal["simulated"] = "simulated"
    data: dict[str, Any] = Field(default_factory=dict)


@dataclass
class RegisteredTool:
    name: str
    description: str
    input_model: type[BaseModel]
    output_model: type[BaseModel]
    requires_verification: bool
    idempotent: bool
    handler: Callable[[BaseModel, ToolExecutionContext], Awaitable[SimulatedToolOutput]]


def _resolve_synthetic_record(student_ref: str, ctx: ToolExecutionContext) -> SyntheticStudentRecord | None:
    record = SYNTHETIC_FIXTURES.get(student_ref)
    if record is None:
        # Fall back to demo fixture matched to tenant for playground convenience
        # while STILL blocking explicit cross-tenant lookups of another institute's fixture!
        return None
    if not ctx.is_super_admin and record.institute_id != ctx.institute_id:
        raise PermissionError("CROSS_TENANT_DENIED")
    return record


async def _handle_get_fee_status(
    payload: BaseModel, ctx: ToolExecutionContext
) -> SimulatedToolOutput:
    inp = StudentRefInput.model_validate(payload.model_dump())
    rec = _resolve_synthetic_record(inp.student_ref, ctx)
    if rec is None:
        return SimulatedToolOutput(data={"found": False, "student_ref": inp.student_ref})
    return SimulatedToolOutput(
        data={
            "found": True,
            "student_ref": rec.student_ref,
            "display_name": rec.display_name,
            "program_name": rec.program_name,
            "pending_fee_inr": rec.pending_fee_inr,
            "due_date_iso": rec.due_date_iso,
            "currency": rec.currency,
            "is_synthetic": True,
        }
    )


async def _handle_get_due_date(
    payload: BaseModel, ctx: ToolExecutionContext
) -> SimulatedToolOutput:
    inp = StudentRefInput.model_validate(payload.model_dump())
    rec = _resolve_synthetic_record(inp.student_ref, ctx)
    if rec is None:
        return SimulatedToolOutput(data={"found": False, "student_ref": inp.student_ref})
    return SimulatedToolOutput(
        data={
            "found": True,
            "student_ref": rec.student_ref,
            "due_date_iso": rec.due_date_iso,
            "is_synthetic": True,
        }
    )


async def _handle_verify_recipient(
    payload: BaseModel, _ctx: ToolExecutionContext
) -> SimulatedToolOutput:
    inp = VerifyRecipientInput.model_validate(payload.model_dump())
    return SimulatedToolOutput(
        data={
            "verified": inp.confirmed,
            "verification_note": inp.verification_note,
            "method": "simulated_verbal_confirmation",
        }
    )


async def _handle_propose_payment_promise(
    payload: BaseModel, _ctx: ToolExecutionContext
) -> SimulatedToolOutput:
    inp = ProposePaymentPromiseInput.model_validate(payload.model_dump())
    return SimulatedToolOutput(
        data={
            "proposal_id": f"sim_promise_{uuid.uuid4().hex[:8]}",
            "status": "proposed_simulated",
            "promised_date_iso": inp.promised_date_iso,
            "amount_inr": inp.amount_inr,
            "payment_method": inp.payment_method,
            "note": inp.note,
            "production_mutation_applied": False,
        }
    )


async def _handle_propose_callback(
    payload: BaseModel, _ctx: ToolExecutionContext
) -> SimulatedToolOutput:
    inp = ProposeCallbackInput.model_validate(payload.model_dump())
    return SimulatedToolOutput(
        data={
            "callback_id": f"sim_cb_{uuid.uuid4().hex[:8]}",
            "status": "proposed_simulated",
            "preferred_date_iso": inp.preferred_date_iso,
            "preferred_time": inp.preferred_time,
            "reason": inp.reason,
            "production_mutation_applied": False,
        }
    )


async def _handle_request_payment_link(
    payload: BaseModel, ctx: ToolExecutionContext
) -> SimulatedToolOutput:
    inp = RequestPaymentLinkInput.model_validate(payload.model_dump())
    rec = _resolve_synthetic_record(inp.student_ref, ctx)
    if rec is None:
        return SimulatedToolOutput(data={"found": False, "sent": False})
    return SimulatedToolOutput(
        data={
            "found": True,
            "sent": False,
            "status": "simulated_request_queued",
            "channel": inp.channel,
            "student_ref": rec.student_ref,
            "production_mutation_applied": False,
        }
    )


async def _handle_request_human_support(
    payload: BaseModel, _ctx: ToolExecutionContext
) -> SimulatedToolOutput:
    inp = RequestHumanSupportInput.model_validate(payload.model_dump())
    return SimulatedToolOutput(
        data={
            "ticket_ref": f"sim_esc_{uuid.uuid4().hex[:8]}",
            "status": "escalation_queued_simulated",
            "category": inp.category,
            "reason": inp.reason,
            "production_mutation_applied": False,
        }
    )


async def _handle_request_opt_out(
    payload: BaseModel, _ctx: ToolExecutionContext
) -> SimulatedToolOutput:
    inp = RequestOptOutInput.model_validate(payload.model_dump())
    return SimulatedToolOutput(
        data={
            "opted_out": True,
            "status": "opt_out_recorded_simulated",
            "reason": inp.reason,
            "production_mutation_applied": False,
        }
    )


async def _handle_get_institute_info(
    _payload: BaseModel, ctx: ToolExecutionContext
) -> SimulatedToolOutput:
    return SimulatedToolOutput(
        data={
            "institute_id": ctx.institute_id,
            "office_hours": "Mon-Sat, 09:30 AM - 06:30 PM IST",
            "support_channel": "Institute Helpdesk (synthetic fixture)",
            "is_synthetic": True,
        }
    )


async def _handle_generate_summary(
    _payload: BaseModel, ctx: ToolExecutionContext
) -> SimulatedToolOutput:
    return SimulatedToolOutput(
        data={
            "session_id": ctx.session_id,
            "status": "summary_ready",
            "production_mutation_applied": False,
        }
    )


class SecureToolRegistry:
    """Allowlisted tool registry enforcing validation, tenant checks, verification, timeout, idempotency."""

    def __init__(self) -> None:
        self._tools: dict[str, RegisteredTool] = {}
        self._idempotency_cache: dict[str, SimulatedToolOutput] = {}
        self._register_defaults()

    def _register_defaults(self) -> None:
        defaults = [
            RegisteredTool(
                name="getFeeStatus",
                description="Fetch simulated pending fee status for a verified recipient.",
                input_model=StudentRefInput,
                output_model=SimulatedToolOutput,
                requires_verification=True,
                idempotent=True,
                handler=_handle_get_fee_status,
            ),
            RegisteredTool(
                name="getDueDate",
                description="Fetch simulated fee due date for a verified recipient.",
                input_model=StudentRefInput,
                output_model=SimulatedToolOutput,
                requires_verification=True,
                idempotent=True,
                handler=_handle_get_due_date,
            ),
            RegisteredTool(
                name="verifyRecipient",
                description="Record simulated recipient identity confirmation.",
                input_model=VerifyRecipientInput,
                output_model=SimulatedToolOutput,
                requires_verification=False,
                idempotent=False,
                handler=_handle_verify_recipient,
            ),
            RegisteredTool(
                name="proposePaymentPromise",
                description="Propose a simulated payment promise (does not mutate production fees).",
                input_model=ProposePaymentPromiseInput,
                output_model=SimulatedToolOutput,
                requires_verification=True,
                idempotent=True,
                handler=_handle_propose_payment_promise,
            ),
            RegisteredTool(
                name="proposeCallback",
                description="Propose a simulated callback request.",
                input_model=ProposeCallbackInput,
                output_model=SimulatedToolOutput,
                requires_verification=False,
                idempotent=True,
                handler=_handle_propose_callback,
            ),
            RegisteredTool(
                name="requestPaymentLink",
                description="Queue a simulated payment link request for a verified recipient.",
                input_model=RequestPaymentLinkInput,
                output_model=SimulatedToolOutput,
                requires_verification=True,
                idempotent=True,
                handler=_handle_request_payment_link,
            ),
            RegisteredTool(
                name="requestHumanSupport",
                description="Escalate conversation to authorized human staff (simulated).",
                input_model=RequestHumanSupportInput,
                output_model=SimulatedToolOutput,
                requires_verification=False,
                idempotent=True,
                handler=_handle_request_human_support,
            ),
            RegisteredTool(
                name="requestOptOut",
                description="Record opt-out and halt automated reminder processing (simulated).",
                input_model=RequestOptOutInput,
                output_model=SimulatedToolOutput,
                requires_verification=False,
                idempotent=True,
                handler=_handle_request_opt_out,
            ),
            RegisteredTool(
                name="getInstituteInformation",
                description="Fetch synthetic institute helpdesk and office hours metadata.",
                input_model=EmptyToolInput,
                output_model=SimulatedToolOutput,
                requires_verification=False,
                idempotent=True,
                handler=_handle_get_institute_info,
            ),
            RegisteredTool(
                name="generateConversationSummary",
                description="Trigger structured conversation summary metadata.",
                input_model=EmptyToolInput,
                output_model=SimulatedToolOutput,
                requires_verification=False,
                idempotent=True,
                handler=_handle_generate_summary,
            ),
        ]
        for tool in defaults:
            self._tools[tool.name] = tool

    def list_tools(self) -> list[dict[str, object]]:
        return [
            {
                "name": t.name,
                "description": t.description,
                "requires_verification": t.requires_verification,
                "execution_mode": "simulated",
            }
            for t in self._tools.values()
        ]

    async def execute(
        self,
        tool_name: str,
        raw_arguments: dict[str, Any],
        ctx: ToolExecutionContext,
    ) -> tuple[SimulatedToolOutput | None, ToolCallAudit]:
        call_id = f"tool_{uuid.uuid4().hex[:10]}"
        started = time.perf_counter()

        tool = self._tools.get(tool_name)
        if tool is None:
            return None, ToolCallAudit(
                call_id=call_id,
                tool_name=tool_name,
                execution_mode="simulated",
                status="rejected",
                input_summary=raw_arguments,
                error_code="TOOL_NOT_ALLOWLISTED",
                error_message=f"Tool '{tool_name}' is not in the allowlist.",
                latency_ms=round((time.perf_counter() - started) * 1000, 2),
            )

        if tool.requires_verification and not ctx.recipient_verified:
            return None, ToolCallAudit(
                call_id=call_id,
                tool_name=tool_name,
                execution_mode="simulated",
                status="rejected",
                input_summary=raw_arguments,
                error_code="VERIFICATION_REQUIRED",
                error_message="Recipient must be verified before accessing fee tools.",
                latency_ms=round((time.perf_counter() - started) * 1000, 2),
            )

        try:
            validated_input = tool.input_model.model_validate(raw_arguments)
        except ValidationError as exc:
            return None, ToolCallAudit(
                call_id=call_id,
                tool_name=tool_name,
                execution_mode="simulated",
                status="rejected",
                input_summary=raw_arguments,
                error_code="INVALID_TOOL_ARGUMENTS",
                error_message=f"Invalid arguments ({exc.error_count()} validation errors).",
                latency_ms=round((time.perf_counter() - started) * 1000, 2),
            )

        cache_key = None
        if tool.idempotent and ctx.idempotency_key:
            cache_key = f"{ctx.institute_id}:{ctx.session_id}:{tool_name}:{ctx.idempotency_key}"
            cached = self._idempotency_cache.get(cache_key)
            if cached is not None:
                return cached, ToolCallAudit(
                    call_id=call_id,
                    tool_name=tool_name,
                    execution_mode="simulated",
                    status="completed",
                    input_summary=validated_input.model_dump(mode="json"),
                    output_summary=cached.data,
                    idempotency_key=ctx.idempotency_key,
                    latency_ms=round((time.perf_counter() - started) * 1000, 2),
                )

        try:
            output = await asyncio.wait_for(
                tool.handler(validated_input, ctx),
                timeout=ctx.timeout_seconds,
            )
            validated_output = tool.output_model.model_validate(output.model_dump())
            result = SimulatedToolOutput.model_validate(validated_output.model_dump())
        except TimeoutError:
            return None, ToolCallAudit(
                call_id=call_id,
                tool_name=tool_name,
                execution_mode="simulated",
                status="timeout",
                input_summary=validated_input.model_dump(mode="json"),
                error_code="TOOL_TIMEOUT",
                error_message="Tool execution timed out.",
                latency_ms=round((time.perf_counter() - started) * 1000, 2),
            )
        except PermissionError as exc:
            return None, ToolCallAudit(
                call_id=call_id,
                tool_name=tool_name,
                execution_mode="simulated",
                status="rejected",
                input_summary=validated_input.model_dump(mode="json"),
                error_code=str(exc) or "FORBIDDEN",
                error_message="Tool execution denied by tenant authorization check.",
                latency_ms=round((time.perf_counter() - started) * 1000, 2),
            )
        except Exception as exc:
            return None, ToolCallAudit(
                call_id=call_id,
                tool_name=tool_name,
                execution_mode="simulated",
                status="failed",
                input_summary=validated_input.model_dump(mode="json"),
                error_code="TOOL_EXECUTION_FAILED",
                error_message=f"Tool failed safely ({type(exc).__name__}).",
                latency_ms=round((time.perf_counter() - started) * 1000, 2),
            )

        if cache_key is not None:
            self._idempotency_cache[cache_key] = result

        return result, ToolCallAudit(
            call_id=call_id,
            tool_name=tool_name,
            execution_mode="simulated",
            status="completed",
            input_summary=validated_input.model_dump(mode="json"),
            output_summary=result.data,
            idempotency_key=ctx.idempotency_key,
            latency_ms=round((time.perf_counter() - started) * 1000, 2),
        )
