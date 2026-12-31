"""Centralized Phase 08 consent-based fee reminder automation engine (sandbox only)."""

from __future__ import annotations

import uuid
from datetime import UTC, datetime, timedelta
from typing import Any

from app.core.exceptions import (
    AuthorizationError,
    ConflictError,
    InvalidTransitionError,
    NotFoundError,
)
from app.models.auth import AuthenticatedPrincipal
from app.models.automation import (
    ALLOWED_CAMPAIGN_TRANSITIONS,
    TERMINAL_JOB_STATES,
    AutomationJobRecord,
    AutomationOverviewMetrics,
    AutomationRuleRecord,
    CampaignActionRequest,
    CampaignEligibilityPreview,
    CampaignRecord,
    CampaignState,
    CreateAutomationRuleRequest,
    CreateCampaignRequest,
    CreatePromiseRequest,
    JobState,
    PaymentPromiseRecord,
    PaymentRevalidationRequest,
    ProcessOutcomeRequest,
    PromiseState,
    StaffNotificationItem,
    SyntheticFeeCandidate,
)
from app.services.automation.suppression import evaluate_suppression

ESTIMATED_COST_PER_SANDBOX_SESSION_USD = 0.0005


def _seed_synthetic_candidates(institute_id: str) -> dict[str, SyntheticFeeCandidate]:
    """Isolated synthetic candidates for sandbox campaign preview & E2E verification."""
    items = [
        SyntheticFeeCandidate(
            student_ref="STU-AUTO-001",
            institute_id=institute_id,
            display_name="Aarav Sharma (Synthetic)",
            overdue_paise=500000,
            remaining_paise=1200000,
        ),
        SyntheticFeeCandidate(
            student_ref="STU-AUTO-002",
            institute_id=institute_id,
            display_name="Riya Verma (Synthetic)",
            overdue_paise=300000,
            remaining_paise=300000,
            consent_granted=False,
        ),
        SyntheticFeeCandidate(
            student_ref="STU-AUTO-003",
            institute_id=institute_id,
            display_name="Kabir Singh (Synthetic)",
            overdue_paise=400000,
            remaining_paise=400000,
            opted_out=True,
        ),
        SyntheticFeeCandidate(
            student_ref="STU-AUTO-004",
            institute_id=institute_id,
            display_name="Ananya Patel (Synthetic)",
            overdue_paise=0,
            remaining_paise=0,
        ),
        SyntheticFeeCandidate(
            student_ref="STU-AUTO-005",
            institute_id=institute_id,
            display_name="Vihaan Mehta (Synthetic)",
            overdue_paise=250000,
            remaining_paise=750000,
            has_dispute=True,
        ),
        SyntheticFeeCandidate(
            student_ref="STU-AUTO-006",
            institute_id=institute_id,
            display_name="Sara Khan (Synthetic)",
            overdue_paise=350000,
            remaining_paise=700000,
            pending_payment_verification=True,
        ),
        SyntheticFeeCandidate(
            student_ref="STU-AUTO-007",
            institute_id=institute_id,
            display_name="Minor Student (Synthetic)",
            is_minor=True,
            has_authorized_adult=False,
            overdue_paise=200000,
            remaining_paise=200000,
        ),
    ]
    return {item.student_ref: item for item in items}


class FeeAutomationEngine:
    """Consent-based, fail-closed sandbox fee reminder automation orchestrator."""

    def __init__(self, *, daily_budget_usd: float = 1.0) -> None:
        self._daily_budget_usd = daily_budget_usd
        self._emergency_stop = False
        self._rules: dict[str, AutomationRuleRecord] = {}
        self._campaigns: dict[str, CampaignRecord] = {}
        self._jobs: dict[str, AutomationJobRecord] = {}
        self._job_idempotency: set[str] = set()
        self._promises: dict[str, PaymentPromiseRecord] = {}
        self._notifications: dict[str, StaffNotificationItem] = {}
        self._candidates: dict[str, dict[str, SyntheticFeeCandidate]] = {}

    def _inst(self, principal: AuthenticatedPrincipal) -> str:
        return principal.institute_id or "inst_alpha"

    def _check_tenant(self, principal: AuthenticatedPrincipal, target_inst: str) -> None:
        if not principal.is_super_admin() and target_inst != principal.institute_id:
            raise AuthorizationError(
                "CROSS_TENANT_ACCESS",
                "Cannot access automation resources belonging to another institute.",
            )

    def _get_candidates(self, institute_id: str) -> dict[str, SyntheticFeeCandidate]:
        if institute_id not in self._candidates:
            self._candidates[institute_id] = _seed_synthetic_candidates(institute_id)
        return self._candidates[institute_id]

    def _notify(self, institute_id: str, dedup_key: str, category: str, message: str) -> None:
        if dedup_key in self._notifications:
            return
        self._notifications[dedup_key] = StaffNotificationItem(
            notification_id=f"ntf_{uuid.uuid4().hex[:8]}",
            institute_id=institute_id,
            dedup_key=dedup_key,
            category=category,
            message=message,
        )

    # --- Emergency Stop ---

    def set_emergency_stop(
        self, principal: AuthenticatedPrincipal, active: bool
    ) -> dict[str, object]:
        self._emergency_stop = active
        if active:
            self._notify(
                self._inst(principal),
                "global_emergency_stop",
                "emergency_stop",
                "Global automation emergency stop activated. All sandbox jobs halted.",
            )
        return {"emergency_stop_active": self._emergency_stop}

    # --- Rules ---

    def list_rules(self, principal: AuthenticatedPrincipal) -> list[AutomationRuleRecord]:
        if principal.is_super_admin():
            return list(self._rules.values())
        return [r for r in self._rules.values() if r.institute_id == principal.institute_id]

    def create_rule(
        self, principal: AuthenticatedPrincipal, req: CreateAutomationRuleRequest
    ) -> AutomationRuleRecord:
        if req.window_start_hour >= req.window_end_hour:
            raise ConflictError("INVALID_WINDOW", "window_start_hour must be before window_end_hour.")
        rid = f"arule_{uuid.uuid4().hex[:8]}"
        rule = AutomationRuleRecord(
            rule_id=rid,
            institute_id=self._inst(principal),
            **req.model_dump(),
        )
        self._rules[rid] = rule
        return rule

    def validate_rules(self, principal: AuthenticatedPrincipal) -> dict[str, object]:
        rules = [r for r in self.list_rules(principal) if r.enabled]
        conflicts: list[str] = []
        seen: set[tuple[str, str | None, str | None]] = set()
        for r in rules:
            key = (r.trigger, r.course_filter, r.batch_filter)
            if key in seen:
                conflicts.append(f"Duplicate active rule for trigger '{r.trigger}' ({r.name}).")
            else:
                seen.add(key)
        return {"valid": len(conflicts) == 0, "conflicts": conflicts, "checked": len(rules)}

    # --- Campaigns & Eligibility Preview ---

    def list_campaigns(self, principal: AuthenticatedPrincipal) -> list[CampaignRecord]:
        if principal.is_super_admin():
            return list(self._campaigns.values())
        return [c for c in self._campaigns.values() if c.institute_id == principal.institute_id]

    def get_campaign(
        self, principal: AuthenticatedPrincipal, campaign_id: str
    ) -> CampaignRecord:
        camp = self._campaigns.get(campaign_id)
        if camp is None:
            raise NotFoundError("CAMPAIGN_NOT_FOUND", f"Campaign '{campaign_id}' not found.")
        self._check_tenant(principal, camp.institute_id)
        return camp

    def create_campaign(
        self, principal: AuthenticatedPrincipal, req: CreateCampaignRequest
    ) -> CampaignRecord:
        cid = f"cmp_{uuid.uuid4().hex[:8]}"
        camp = CampaignRecord(
            campaign_id=cid,
            institute_id=self._inst(principal),
            name=req.name,
            rule_id=req.rule_id,
            agent_id=req.agent_id,
            language=req.language,
            timezone=req.timezone,
            scheduled_for_iso=req.scheduled_for_iso,
            budget_limit_usd=req.budget_limit_usd,
        )
        self._campaigns[cid] = camp
        return camp

    def preview_campaign_eligibility(
        self,
        principal: AuthenticatedPrincipal,
        campaign_id: str,
        *,
        current_hour_local: int = 12,
    ) -> CampaignEligibilityPreview:
        camp = self.get_campaign(principal, campaign_id)
        candidates = self._get_candidates(camp.institute_id)
        eligible_refs: list[str] = []
        excluded_details: list[dict[str, Any]] = []
        exclusions_by_cat: dict[str, int] = {}

        for ref, cand in candidates.items():
            dup_exists = any(
                j.campaign_id == campaign_id
                and j.student_ref == ref
                and j.state not in TERMINAL_JOB_STATES
                for j in self._jobs.values()
            )
            check = evaluate_suppression(
                cand,
                emergency_stop_active=self._emergency_stop,
                current_hour_local=current_hour_local,
                duplicate_job_exists=dup_exists,
            )
            if check.suppressed:
                for cat in check.categories:
                    exclusions_by_cat[cat] = exclusions_by_cat.get(cat, 0) + 1
                excluded_details.append(
                    {
                        "student_ref": ref,
                        "display_name": cand.display_name,
                        "categories": check.categories,
                        "reasons": check.reasons,
                    }
                )
            else:
                eligible_refs.append(ref)

        est_cost = round(len(eligible_refs) * ESTIMATED_COST_PER_SANDBOX_SESSION_USD, 6)
        camp.eligible_count = len(eligible_refs)
        camp.excluded_count = len(excluded_details)
        camp.estimated_cost_usd = est_cost
        camp.updated_at = datetime.now(UTC)

        return CampaignEligibilityPreview(
            campaign_id=campaign_id,
            total_evaluated=len(candidates),
            eligible_count=len(eligible_refs),
            excluded_count=len(excluded_details),
            exclusions_by_category=exclusions_by_cat,
            eligible_refs=eligible_refs,
            excluded_details=excluded_details,
            estimated_cost_usd=est_cost,
        )

    def apply_campaign_action(
        self,
        principal: AuthenticatedPrincipal,
        campaign_id: str,
        req: CampaignActionRequest,
        *,
        current_hour_local: int = 12,
    ) -> CampaignRecord:
        camp = self.get_campaign(principal, campaign_id)
        target_map: dict[str, CampaignState] = {
            "submit": CampaignState.REVIEW_REQUIRED,
            "approve": CampaignState.APPROVED,
            "schedule": CampaignState.SCHEDULED,
            "run_sandbox": CampaignState.RUNNING,
            "pause": CampaignState.PAUSED,
            "resume": CampaignState.RUNNING,
            "cancel": CampaignState.CANCELLED,
            "archive": CampaignState.COMPLETED,
        }
        target = target_map[req.action]
        if target != camp.state and target not in ALLOWED_CAMPAIGN_TRANSITIONS[camp.state]:
            raise InvalidTransitionError(
                f"Campaign transition {camp.state.value} -> {target.value} is not allowed."
            )

        if req.action == "submit":
            self._notify(
                camp.institute_id,
                f"camp_review_{camp.campaign_id}",
                "campaign_review_required",
                f"Campaign '{camp.name}' requires authorized review.",
            )
        elif req.action == "approve":
            preview = self.preview_campaign_eligibility(
                principal, campaign_id, current_hour_local=current_hour_local
            )
            if preview.estimated_cost_usd > camp.budget_limit_usd:
                raise ConflictError(
                    "BUDGET_EXCEEDED",
                    "Estimated campaign cost exceeds configured budget limit.",
                )
        elif req.action == "schedule":
            preview = self.preview_campaign_eligibility(
                principal, campaign_id, current_hour_local=current_hour_local
            )
            for ref in preview.eligible_refs:
                idem = f"{camp.campaign_id}:{ref}:{datetime.now(UTC).date().isoformat()}"
                if idem in self._job_idempotency:
                    continue
                self._job_idempotency.add(idem)
                jid = f"job_{uuid.uuid4().hex[:10]}"
                self._jobs[jid] = AutomationJobRecord(
                    job_id=jid,
                    idempotency_key=idem,
                    campaign_id=camp.campaign_id,
                    institute_id=camp.institute_id,
                    student_ref=ref,
                    state=JobState.SCHEDULED,
                    expires_at=datetime.now(UTC) + timedelta(days=1),
                )
        elif req.action in ("run_sandbox", "resume"):
            if self._emergency_stop:
                raise ConflictError("EMERGENCY_STOP_ACTIVE", "Global emergency stop is active.")
            # Revalidate eligibility immediately before executing every pending job!
            candidates = self._get_candidates(camp.institute_id)
            for job in self._jobs.values():
                if job.campaign_id != camp.campaign_id or job.state != JobState.SCHEDULED:
                    continue
                cand = candidates.get(job.student_ref)
                check = evaluate_suppression(
                    cand,
                    emergency_stop_active=self._emergency_stop,
                    current_hour_local=current_hour_local,
                )
                if check.suppressed:
                    job.state = JobState.SKIPPED
                    job.failure_kind = "suppression"
                    job.failure_reason = "; ".join(check.reasons)
                    camp.skipped_jobs += 1
                else:
                    job.state = JobState.COMPLETED
                    job.worker_id = "sandbox_worker_01"
                    camp.completed_jobs += 1
                job.updated_at = datetime.now(UTC)
            target = CampaignState.COMPLETED
        elif req.action == "cancel":
            for job in self._jobs.values():
                if job.campaign_id == camp.campaign_id and job.state not in TERMINAL_JOB_STATES:
                    job.state = JobState.CANCELLED
                    job.failure_kind = "recipient"
                    job.failure_reason = "Campaign cancelled."
                    job.updated_at = datetime.now(UTC)
                    camp.cancelled_jobs += 1

        camp.state = target
        camp.updated_at = datetime.now(UTC)
        return camp

    # --- Real-Time Payment Revalidation ---

    def revalidate_payment(
        self, principal: AuthenticatedPrincipal, req: PaymentRevalidationRequest
    ) -> dict[str, object]:
        inst = self._inst(principal)
        candidates = self._get_candidates(inst)
        cand = candidates.get(req.student_ref)
        cancelled_job_ids: list[str] = []
        updated_promises: list[str] = []

        if cand is not None:
            if req.is_refund:
                cand.remaining_paise += req.verified_paid_amount_paise
                cand.overdue_paise += req.verified_paid_amount_paise
                # Never assume a refund automatically re-enables contact!
            else:
                cand.overdue_paise = max(0, cand.overdue_paise - req.verified_paid_amount_paise)
                cand.remaining_paise = max(0, cand.remaining_paise - req.verified_paid_amount_paise)

            if not req.is_refund and cand.overdue_paise == 0 and cand.remaining_paise == 0:
                for job in self._jobs.values():
                    if (
                        job.institute_id == inst
                        and job.student_ref == req.student_ref
                        and job.state not in TERMINAL_JOB_STATES
                    ):
                        job.state = JobState.CANCELLED
                        job.failure_kind = "payment_update"
                        job.failure_reason = "Cancelled due to verified full payment."
                        job.updated_at = datetime.now(UTC)
                        cancelled_job_ids.append(job.job_id)

        if not req.is_refund:
            for promise in self._promises.values():
                if (
                    promise.institute_id == inst
                    and promise.student_ref == req.student_ref
                    and promise.status
                    in {
                        PromiseState.PROPOSED,
                        PromiseState.CONFIRMED,
                        PromiseState.UPCOMING,
                        PromiseState.PARTIALLY_FULFILLED,
                    }
                ):
                    promise.verified_paid_paise += req.verified_paid_amount_paise
                    promise.remaining_promised_paise = max(
                        0, promise.promised_amount_paise - promise.verified_paid_paise
                    )
                    promise.status = (
                        PromiseState.FULFILLED
                        if promise.remaining_promised_paise == 0
                        else PromiseState.PARTIALLY_FULFILLED
                    )
                    promise.updated_at = datetime.now(UTC)
                    updated_promises.append(promise.promise_id)

        return {
            "student_ref": req.student_ref,
            "is_refund": req.is_refund,
            "new_overdue_paise": cand.overdue_paise if cand else None,
            "new_remaining_paise": cand.remaining_paise if cand else None,
            "cancelled_jobs": cancelled_job_ids,
            "updated_promises": updated_promises,
        }

    # --- Promises, Outcomes, Jobs, Notifications, Overview ---

    def create_promise(
        self, principal: AuthenticatedPrincipal, req: CreatePromiseRequest
    ) -> PaymentPromiseRecord:
        pid = f"prm_{uuid.uuid4().hex[:8]}"
        rec = PaymentPromiseRecord(
            promise_id=pid,
            institute_id=self._inst(principal),
            student_ref=req.student_ref,
            promised_amount_paise=req.promised_amount_paise,
            remaining_promised_paise=req.promised_amount_paise,
            promised_date_iso=req.promised_date_iso,
            conversation_id=req.conversation_id,
            status=PromiseState.PENDING_REVIEW,
        )
        self._promises[pid] = rec
        return rec

    def list_promises(self, principal: AuthenticatedPrincipal) -> list[PaymentPromiseRecord]:
        if principal.is_super_admin():
            return list(self._promises.values())
        return [p for p in self._promises.values() if p.institute_id == principal.institute_id]

    def process_outcome(
        self, principal: AuthenticatedPrincipal, req: ProcessOutcomeRequest
    ) -> dict[str, object]:
        inst = self._inst(principal)
        cand = self._get_candidates(inst).get(req.student_ref)
        actions_taken: list[str] = []

        if req.outcome == "opt_out":
            if cand:
                cand.opted_out = True
            actions_taken.append("suppressed_opt_out")
        elif req.outcome == "wrong_number":
            if cand:
                cand.wrong_number = True
            actions_taken.append("suppressed_wrong_number")
        elif req.outcome == "payment_already_completed_claim":
            if cand:
                cand.pending_payment_verification = True
            self._notify(
                inst,
                f"verify_{req.student_ref}",
                "payment_verification_required",
                f"Payment claim for {req.student_ref} requires staff ledger verification.",
            )
            actions_taken.append("flagged_payment_verification")
        elif req.outcome == "fee_dispute":
            if cand:
                cand.has_dispute = True
            self._notify(
                inst,
                f"dispute_{req.student_ref}",
                "fee_dispute",
                f"Fee dispute raised for {req.student_ref}; escalated to human review.",
            )
            actions_taken.append("escalated_dispute")
        elif req.outcome in ("financial_difficulty", "human_assistance_requested", "installment_request"):
            if cand:
                cand.has_pending_escalation = True
            self._notify(
                inst,
                f"esc_{req.student_ref}_{req.outcome}",
                "human_assistance_requested",
                f"{req.outcome} for {req.student_ref}; queued for staff review.",
            )
            actions_taken.append("escalated_human_staff")
        elif req.outcome == "payment_promise" and req.promised_amount_paise and req.promised_date_iso:
            self.create_promise(
                principal,
                CreatePromiseRequest(
                    student_ref=req.student_ref,
                    promised_amount_paise=req.promised_amount_paise,
                    promised_date_iso=req.promised_date_iso,
                    conversation_id=req.conversation_id,
                ),
            )
            actions_taken.append("created_promise_proposal")
        else:
            actions_taken.append(f"recorded_outcome_{req.outcome}")

        return {"student_ref": req.student_ref, "outcome": req.outcome, "actions": actions_taken}

    def list_jobs(self, principal: AuthenticatedPrincipal) -> list[AutomationJobRecord]:
        if principal.is_super_admin():
            return list(self._jobs.values())
        return [j for j in self._jobs.values() if j.institute_id == principal.institute_id]

    def list_notifications(self, principal: AuthenticatedPrincipal) -> list[StaffNotificationItem]:
        if principal.is_super_admin():
            return list(self._notifications.values())
        return [n for n in self._notifications.values() if n.institute_id == principal.institute_id]

    def get_overview(self, principal: AuthenticatedPrincipal) -> AutomationOverviewMetrics:
        inst = self._inst(principal)
        candidates = self._get_candidates(inst).values()
        suppressed = sum(
            1 for c in candidates if evaluate_suppression(c, emergency_stop_active=self._emergency_stop).suppressed
        )
        rules = self.list_rules(principal)
        campaigns = self.list_campaigns(principal)
        jobs = self.list_jobs(principal)
        promises = self.list_promises(principal)
        completed = sum(1 for j in jobs if j.state == JobState.COMPLETED)

        return AutomationOverviewMetrics(
            institute_id=inst,
            emergency_stop_active=self._emergency_stop,
            active_rules=sum(1 for r in rules if r.enabled),
            draft_campaigns=sum(1 for c in campaigns if c.state == CampaignState.DRAFT),
            scheduled_jobs=sum(1 for j in jobs if j.state == JobState.SCHEDULED),
            eligible_records=len(candidates) - suppressed,
            excluded_records=suppressed,
            pending_human_reviews=sum(
                1 for c in candidates if c.has_dispute or c.has_pending_escalation
            ),
            payment_promises=len(promises),
            pending_payment_verifications=sum(
                1 for c in candidates if c.pending_payment_verification
            ),
            suppressed_contacts=suppressed,
            completed_sandbox_sessions=completed,
            failed_jobs=sum(1 for j in jobs if j.state == JobState.FAILED),
            estimated_usage_cost_usd=round(
                completed * ESTIMATED_COST_PER_SANDBOX_SESSION_USD, 6
            ),
        )
