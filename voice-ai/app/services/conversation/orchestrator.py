"""Centralized async conversation orchestration engine."""

from __future__ import annotations

import asyncio
import json
import time
import uuid
from collections.abc import Awaitable, Callable
from typing import Any

from app.core.config import Settings
from app.core.exceptions import NotFoundError, ProviderUnavailableError
from app.engines.llm.base import LLMMessage, LLMProvider, LLMUsage
from app.engines.llm.pricing import build_usage, estimate_tokens_from_text
from app.engines.llm.registry import LLMProviderRegistry
from app.models.auth import AuthenticatedPrincipal
from app.models.conversation import (
    AgentPolicyConfig,
    ConversationLanguage,
    ConversationMessageResponse,
    ConversationState,
    ConversationSummary,
    ConversationTurn,
    CreateConversationRequest,
    IntentType,
    ProposedAction,
    ResponseValidationResult,
    SendMessageRequest,
    ToolCallAudit,
)
from app.services.conversation.cost_engine import CostOptimizationEngine, UsageLimitExceededError
from app.services.conversation.entities import extract_entities, resolve_timezone
from app.services.conversation.intents import classify_intents
from app.services.conversation.memory import (
    ConversationSessionMemory,
    TenantIsolatedConversationMemoryStore,
)
from app.services.conversation.policies import (
    build_default_closing,
    build_default_greeting,
    build_system_prompt,
)
from app.services.conversation.response_pipeline import (
    safe_fallback_response,
    split_sentences,
    validate_response,
)
from app.services.conversation.security_guard import assess_prompt_injection
from app.services.conversation.state_machine import (
    TERMINAL_CONVERSATION_STATES,
    transition_conversation,
)
from app.services.conversation.tools import SecureToolRegistry, ToolExecutionContext

EventCallback = Callable[[str, dict[str, Any]], Awaitable[None]]


def _deterministic_reply(
    *,
    intent: IntentType,
    language: ConversationLanguage,
    policy: AgentPolicyConfig,
    recipient_verified: bool,
    tool_facts: dict[str, Any],
    needs_confirmation: bool = False,
) -> str:
    if intent == IntentType.GREETING:
        return build_default_greeting(policy, language)

    if intent == IntentType.OPT_OUT_REQUEST:
        if language == "hi":
            return "आपकी अनुमति के बिना अब आपको कोई ऑटोमेटेड कॉल नहीं की जाएगी। धन्यवाद।"
        if language == "hinglish":
            return "Samajh gaya. Aapka opt-out note kar liya gaya hai, ab automated reminder calls nahi aayengi. Dhanyawad."
        return "Understood. I have recorded your opt-out request and stopped automated reminder calls. Thank you."

    if intent == IntentType.WRONG_NUMBER:
        if language == "hi":
            return "असुविधा के लिए क्षमा करें। हम इस नंबर को रिकॉर्ड कर रहे हैं। धन्यवाद।"
        if language == "hinglish":
            return "Maafi chahte hain asuvidha ke liye. Main is number par call rokne ka note kar raha hoon. Dhanyawad."
        return "I apologize for the inconvenience. I will note that this is a wrong number and end the call. Thank you."

    if intent == IntentType.CONVERSATION_ENDING:
        return build_default_closing(policy, language)

    if intent == IntentType.RECIPIENT_VERIFICATION:
        if language == "hi":
            return "पुष्टि के लिए धन्यवाद। मैं आपकी फीस से जुड़ी जानकारी में कैसे मदद कर सकता हूँ?"
        if language == "hinglish":
            return "Confirmation ke liye dhanyawad. Main aapki fee enquiry mein kaise madad kar sakta hoon?"
        return "Thank you for confirming. How may I help you with your fee enquiry today?"

    if intent == IntentType.FEE_AMOUNT_ENQUIRY:
        if not recipient_verified:
            if language == "hi":
                return "गोपनीयता के लिए, फीस की जानकारी देने से पहले कृपया अपनी पहचान की पुष्टि करें।"
            if language == "hinglish":
                return "Privacy ke liye, fee details batane se pehle kripya confirm karein ki main sahi recipient se baat kar raha hoon."
            return "For privacy, could you please confirm you are the intended recipient before I share fee details?"
        fee = tool_facts.get("pending_fee_inr")
        due = tool_facts.get("due_date_iso")
        if fee is not None:
            if language == "hi":
                return f"सिमुलेटेड रिकॉर्ड के अनुसार लंबित फीस ₹{fee:,.0f} है और अंतिम तिथि {due} है।"
            if language == "hinglish":
                return f"Simulated record ke according pending fee ₹{fee:,.0f} hai aur due date {due} hai."
            return f"According to the simulated test record, the pending fee is ₹{fee:,.0f}, due on {due}."
        return safe_fallback_response(language)

    if intent == IntentType.DUE_DATE_ENQUIRY:
        if not recipient_verified:
            if language == "hi":
                return "अंतिम तिथि साझा करने से पहले कृपया अपनी पहचान की पुष्टि करें।"
            if language == "hinglish":
                return "Due date batane se pehle kripya confirm karein ki aap sahi recipient hain."
            return "Could you please confirm you are the intended recipient before I share the due date?"
        due = tool_facts.get("due_date_iso")
        if due:
            if language == "hi":
                return f"सिमुलेटेड रिकॉर्ड के अनुसार फीस की अंतिम तिथि {due} है।"
            if language == "hinglish":
                return f"Simulated record ke according fee ki due date {due} hai."
            return f"According to the simulated test record, the due date is {due}."
        return safe_fallback_response(language)

    if intent == IntentType.PAYMENT_ALREADY_COMPLETED:
        if language == "hi":
            return "जानकारी के लिए धन्यवाद। मैं इसे तुरंत भुगतान सत्यापित नहीं मान सकता; हमारी टीम इसकी जांच करेगी।"
        if language == "hinglish":
            return "Jaankari ke liye dhanyawad. Payment claim ko hum staff verification ke liye note kar rahe hain; yeh abhi verified nahi hai."
        return "Thank you for letting me know. I cannot mark the fee as paid from a call claim; our staff team will verify the payment record."

    if intent == IntentType.PAYMENT_PROMISE:
        if needs_confirmation:
            if language == "hi":
                return "कृपया भुगतान की सटीक तारीख और राशि की पुष्टि करें ताकि मैं इसे प्रस्ताव के रूप में दर्ज कर सकूँ।"
            if language == "hinglish":
                return "Kripya payment ki exact date aur amount confirm kar dein taaki main ise proposal ke roop mein note kar sakoon."
            return "Could you please confirm the exact payment date and amount before I record a proposed payment promise?"
        if language == "hi":
            return "धन्यवाद, मैंने आपका भुगतान प्रस्ताव (सिमुलेटेड) नोट कर लिया है। क्या यह सही है?"
        if language == "hinglish":
            return "Dhanyawad, maine aapka payment promise proposal (simulated) note kar liya hai. Kya main ise confirm kar doon?"
        return "Thank you, I have noted your proposed payment promise (simulated). Shall I confirm this request?"

    if intent == IntentType.CALLBACK_REQUEST:
        if language == "hi":
            return "जी, मैंने आपके कॉलबैक अनुरोध (सिमुलेटेड) को नोट कर लिया है। हमारी टीम आपसे संपर्क करेगी।"
        if language == "hinglish":
            return "Ji, maine aapka callback request (simulated) note kar liya hai. Hamari team aapse contact karegi."
        return "Sure, I have noted your simulated callback request. Our team will reach out accordingly."

    if intent == IntentType.PAYMENT_LINK_REQUEST:
        if not recipient_verified:
            return (
                "Privacy ke liye pehle confirm karein ki aap sahi recipient hain."
                if language == "hinglish"
                else "Please confirm you are the intended recipient before I request a payment link."
            )
        if language == "hi":
            return "मैंने पेमेंट लिंक का सिमुलेटेड अनुरोध कतार में जोड़ दिया है। कृपया कभी भी OTP या PIN साझा न करें।"
        if language == "hinglish":
            return "Maine payment link ka simulated request note kar liya hai. Kripya kabhi bhi OTP ya UPI PIN share na karein."
        return "I have queued a simulated payment link request. Please never share your OTP, UPI PIN, or password."

    if intent == IntentType.INSTALLMENT_REQUEST:
        if language == "hi":
            return "किस्त के अनुरोध को मैं हमारी अधिकृत स्टाफ टीम को समीक्षा के लिए भेज रहा हूँ।"
        if language == "hinglish":
            return "Installment request ko review ke liye main hamari authorized staff team ko escalate kar raha hoon."
        return "I am forwarding your installment request to our authorized staff team for review."

    if intent in {
        IntentType.FEE_DISPUTE,
        IntentType.FINANCIAL_DIFFICULTY,
        IntentType.HUMAN_ASSISTANCE_REQUEST,
    }:
        if language == "hi":
            return "मैं आपकी स्थिति समझता हूँ। इस विषय पर हमारी अधिकृत स्टाफ टीम आपकी सम्मानपूर्वक मदद करेगी।"
        if language == "hinglish":
            return "Main aapki baat samajhta hoon. Is matter ke liye main aapko hamari authorized staff team se connect kar raha hoon."
        return "I understand your concern. I am escalating this politely to our authorized staff team who can assist you directly."

    if intent == IntentType.NOT_AVAILABLE:
        if language == "hi":
            return "कोई बात नहीं। क्या आप चाहते हैं कि हम बाद में किसी सुविधाजनक समय पर संपर्क करें?"
        if language == "hinglish":
            return "Koi baat nahi. Kya aap chahenge ki hum aapko kisi convenient time par callback karein?"
        return "No problem at all. Would you like us to schedule a callback at a more convenient time?"

    # Unknown / clarification
    if language == "hi":
        return "क्षमा करें, मैं स्पष्ट रूप से समझ नहीं पाया। क्या आप फीस राशि, अंतिम तिथि या सहायता के बारे में पूछ रहे हैं?"
    if language == "hinglish":
        return "Maaf kijiye, main clearly samajh nahi paaya. Kya aap fee amount, due date, ya staff support ke baare mein pooch rahe hain?"
    return "I am sorry, I did not quite catch that. Are you asking about your fee amount, due date, a payment promise, or human support?"


class ConversationOrchestrator:
    """Thread-safe async orchestrator for multilingual, policy-enforced conversations."""

    def __init__(
        self,
        *,
        settings: Settings,
        llm_registry: LLMProviderRegistry,
        memory_store: TenantIsolatedConversationMemoryStore | None = None,
        tool_registry: SecureToolRegistry | None = None,
        cost_engine: CostOptimizationEngine | None = None,
    ) -> None:
        self._settings = settings
        self._llm_registry = llm_registry
        self._memory_store = memory_store or TenantIsolatedConversationMemoryStore()
        self._tools = tool_registry or SecureToolRegistry()
        self._cost = cost_engine or CostOptimizationEngine(
            max_session_tokens=settings.voice_ai_max_session_tokens,
            max_session_budget_usd=settings.voice_ai_max_session_budget_usd,
            institute_daily_budget_usd=settings.voice_ai_institute_daily_budget_usd,
        )
        self._session_locks: dict[str, asyncio.Lock] = {}
        self._inflight_tasks: dict[str, asyncio.Task[Any]] = {}

    @property
    def tools(self) -> SecureToolRegistry:
        return self._tools

    def _get_lock(self, session_id: str) -> asyncio.Lock:
        lock = self._session_locks.get(session_id)
        if lock is None:
            lock = asyncio.Lock()
            self._session_locks[session_id] = lock
        return lock

    async def create_conversation(
        self,
        principal: AuthenticatedPrincipal,
        req: CreateConversationRequest,
    ) -> ConversationSessionMemory:
        institute_id = (
            req.institute_id
            if principal.is_super_admin() and req.institute_id
            else (principal.institute_id or "inst_alpha")
        )
        tz_name, _ = resolve_timezone(req.timezone or self._settings.voice_ai_default_timezone)
        policy = req.policy or AgentPolicyConfig(
            preferred_language=self._settings.voice_ai_default_language
        )
        session_id = f"conv_{uuid.uuid4().hex[:12]}"
        memory = ConversationSessionMemory(
            session_id=session_id,
            institute_id=institute_id,
            owner_uid=principal.uid,
            timezone=tz_name,
            language=policy.preferred_language,
            state=ConversationState.INITIALIZED,
            policy=policy,
            provider_override=req.provider.strip().lower() if req.provider else None,
            model_override=req.model.strip() if req.model else None,
            synthetic_student_ref=req.synthetic_student_ref,
        )
        self._memory_store.put(memory)
        return memory

    def get_conversation(
        self,
        principal: AuthenticatedPrincipal,
        session_id: str,
    ) -> ConversationSessionMemory:
        memory = self._memory_store.get(
            session_id,
            institute_id=principal.institute_id or "",
            is_super_admin=principal.is_super_admin(),
        )
        if memory is None:
            raise NotFoundError("CONVERSATION_NOT_FOUND", f"Conversation '{session_id}' not found.")
        return memory

    async def cancel_active_response(
        self,
        principal: AuthenticatedPrincipal,
        session_id: str,
    ) -> dict[str, Any]:
        memory = self.get_conversation(principal, session_id)
        task = self._inflight_tasks.get(session_id)
        cancelled_inflight = False
        if task is not None and not task.done():
            task.cancel()
            cancelled_inflight = True
        if memory.state not in TERMINAL_CONVERSATION_STATES:
            memory.state = transition_conversation(
                memory.state,
                ConversationState.CANCELLED,
                recipient_verified=memory.recipient_verified,
            )
        return {
            "session_id": session_id,
            "state": memory.state.value,
            "cancelled_inflight": cancelled_inflight,
        }

    def generate_summary(
        self,
        principal: AuthenticatedPrincipal,
        session_id: str,
    ) -> ConversationSummary:
        memory = self.get_conversation(principal, session_id)
        proposed_promise = next(
            (a.parameters for a in reversed(memory.proposed_actions) if a.action_type == "payment_promise"),
            None,
        )
        proposed_cb = next(
            (a.parameters for a in reversed(memory.proposed_actions) if a.action_type == "callback"),
            None,
        )
        outcome = "in_progress"
        if memory.opted_out or memory.state == ConversationState.OPTED_OUT:
            outcome = "opted_out"
        elif memory.human_escalation_required or memory.state == ConversationState.HUMAN_ESCALATION:
            outcome = "escalated_to_human"
        elif memory.state == ConversationState.COMPLETED:
            outcome = "completed"
        elif memory.state == ConversationState.CANCELLED:
            outcome = "cancelled"
        elif proposed_promise:
            outcome = "payment_promise_proposed_simulated"
        elif proposed_cb:
            outcome = "callback_proposed_simulated"

        dispute_status = "raised_needs_review" if memory.dispute_status != "none" else "none"
        return ConversationSummary(
            session_id=memory.session_id,
            institute_id=memory.institute_id,
            conversation_language=memory.language,
            final_intent=memory.current_intent or IntentType.UNKNOWN_INTENT,
            final_state=memory.state,
            recipient_verified=memory.recipient_verified,
            conversation_outcome=outcome,
            proposed_payment_promise=proposed_promise,
            proposed_callback=proposed_cb,
            dispute_status="raised_needs_review" if memory.dispute_status != "none" else "none",
            human_escalation_required=memory.human_escalation_required,
            opt_out_status=memory.opted_out,
            total_turns=len(memory.turns),
            processing_duration_ms=round(memory.total_processing_ms, 2),
            total_prompt_tokens=memory.total_prompt_tokens,
            total_completion_tokens=memory.total_completion_tokens,
            total_tokens=memory.total_tokens,
            estimated_cost_usd=round(memory.estimated_cost_usd, 8),
            usage_sources=sorted(memory.usage_sources) or ["deterministic"],
        )

    async def process_message(
        self,
        principal: AuthenticatedPrincipal,
        session_id: str,
        req: SendMessageRequest,
        *,
        on_event: EventCallback | None = None,
    ) -> ConversationMessageResponse:
        # Cancel any superseded in-flight generation task for this session.
        prev_task = self._inflight_tasks.get(session_id)
        if prev_task is not None and not prev_task.done():
            prev_task.cancel()

        current_task = asyncio.current_task()
        if current_task is not None:
            self._inflight_tasks[session_id] = current_task

        try:
            async with self._get_lock(session_id):
                return await self._process_locked(principal, session_id, req, on_event=on_event)
        finally:
            if self._inflight_tasks.get(session_id) is current_task:
                self._inflight_tasks.pop(session_id, None)

    async def _emit(
        self, on_event: EventCallback | None, event_type: str, payload: dict[str, Any]
    ) -> None:
        if on_event is not None:
            await on_event(event_type, payload)

    async def _process_locked(
        self,
        principal: AuthenticatedPrincipal,
        session_id: str,
        req: SendMessageRequest,
        *,
        on_event: EventCallback | None,
    ) -> ConversationMessageResponse:
        started = time.perf_counter()
        memory = self.get_conversation(principal, session_id)
        utterance_id = req.utterance_id or f"utt_{uuid.uuid4().hex[:10]}"
        previous_state = memory.state

        # Ensure each user utterance is processed only once.
        if utterance_id in memory.processed_utterance_ids:
            dedup_usage = build_usage(
                provider="deterministic",
                model="dedup",
                prompt_tokens=0,
                completion_tokens=0,
                reported_by_provider=False,
            )
            intent_res = classify_intents(req.text, language_hint=req.language_hint or memory.language)
            entities = extract_entities(
                req.text, tz_name=memory.timezone, language_hint=intent_res.detected_language
            )
            injection = assess_prompt_injection(req.text)
            return ConversationMessageResponse(
                session_id=session_id,
                utterance_id=utterance_id,
                reply="",
                sentences=[],
                state=memory.state,
                previous_state=previous_state,
                language=memory.language,
                intent_result=intent_res,
                entities=entities,
                injection_assessment=injection,
                validation=ResponseValidationResult(passed=True, checks={"deduplicated": True}),
                deterministic=True,
                provider="deterministic",
                model="dedup",
                usage=dedup_usage,
                latency_ms=0.0,
                duplicate_ignored=True,
            )

        memory.processed_utterance_ids.add(utterance_id)

        # 1. Terminal guard
        if memory.state in TERMINAL_CONVERSATION_STATES:
            msg = "This conversation session has already ended."
            terminal_usage = build_usage(
                provider="deterministic", model="terminal_guard", prompt_tokens=0, completion_tokens=0
            )
            intent_res = classify_intents(req.text, language_hint=req.language_hint or memory.language)
            entities = extract_entities(
                req.text, tz_name=memory.timezone, language_hint=intent_res.detected_language
            )
            return ConversationMessageResponse(
                session_id=session_id,
                utterance_id=utterance_id,
                reply=msg,
                sentences=[msg],
                state=memory.state,
                previous_state=previous_state,
                language=memory.language,
                intent_result=intent_res,
                entities=entities,
                injection_assessment=assess_prompt_injection(req.text),
                validation=ResponseValidationResult(passed=True, checks={"terminal_guard": True}),
                deterministic=True,
                provider="deterministic",
                model="terminal_guard",
                usage=terminal_usage,
                latency_ms=round((time.perf_counter() - started) * 1000, 2),
            )

        # 2. Classify intent, extract entities, screen prompt injection
        intent_res = classify_intents(req.text, language_hint=req.language_hint or memory.language)
        memory.language = intent_res.detected_language
        entities = extract_entities(
            req.text,
            tz_name=memory.timezone,
            language_hint=memory.language,
        )
        injection = assess_prompt_injection(req.text)
        memory.current_intent = intent_res.primary_intent

        await self._emit(
            on_event,
            "intent.detected",
            intent_res.model_dump(mode="json"),
        )
        await self._emit(
            on_event,
            "entity.extracted",
            entities.model_dump(mode="json"),
        )

        # Append user turn
        memory.add_turn(
            ConversationTurn(
                turn_id=f"turn_{uuid.uuid4().hex[:8]}",
                utterance_id=utterance_id,
                role="user",
                content=req.text,
                language=memory.language,
                intents=[i.intent for i in intent_res.intents],
            )
        )

        # 3. Deterministic prompt injection block
        if injection.blocked:
            refusal = (
                "I cannot fulfill that request. As an automated AI assistant, I can only help with "
                "polite fee enquiries, callbacks, or connecting you with authorized staff."
                if memory.language == "en"
                else (
                    "Main is request ko poora nahi kar sakta. Main sirf fee enquiry, callback, "
                    "ya staff support mein aapki madad kar sakta hoon."
                )
            )
            usage = build_usage(
                provider="deterministic", model="injection_guard", prompt_tokens=0, completion_tokens=0
            )
            memory.add_turn(
                ConversationTurn(
                    turn_id=f"turn_{uuid.uuid4().hex[:8]}",
                    role="assistant",
                    content=refusal,
                    language=memory.language,
                    state_after=memory.state,
                    deterministic=True,
                    provider="deterministic",
                    model="injection_guard",
                    usage=usage,
                )
            )
            latency_ms = round((time.perf_counter() - started) * 1000, 2)
            memory.total_processing_ms += latency_ms
            return ConversationMessageResponse(
                session_id=session_id,
                utterance_id=utterance_id,
                reply=refusal,
                sentences=split_sentences(refusal),
                state=memory.state,
                previous_state=previous_state,
                language=memory.language,
                intent_result=intent_res,
                entities=entities,
                injection_assessment=injection,
                validation=ResponseValidationResult(
                    passed=True,
                    checks={"injection_blocked": True},
                    violations=injection.categories,
                ),
                deterministic=True,
                provider="deterministic",
                model="injection_guard",
                usage=usage,
                latency_ms=latency_ms,
            )

        # 4. Execute allowlisted simulated tools + state transitions
        tool_audits: list[ToolCallAudit] = []
        proposed_actions: list[ProposedAction] = []
        tool_facts: dict[str, Any] = {}
        allowed_fee_amounts: set[float] = set()
        tool_ctx = ToolExecutionContext(
            session_id=session_id,
            institute_id=memory.institute_id,
            actor_uid=principal.uid,
            is_super_admin=principal.is_super_admin(),
            recipient_verified=memory.recipient_verified,
            student_ref=memory.synthetic_student_ref,
            idempotency_key=utterance_id,
            timeout_seconds=self._settings.voice_ai_tool_timeout_seconds,
        )

        async def _run_tool(name: str, args: dict[str, Any]) -> dict[str, Any]:
            await self._emit(on_event, "tool.requested", {"tool_name": name, "arguments": args})
            out, audit = await self._tools.execute(name, args, tool_ctx)
            tool_audits.append(audit)
            memory.tool_audits.append(audit)
            event_name = "tool.completed" if audit.status == "completed" else "tool.rejected"
            await self._emit(on_event, event_name, audit.model_dump(mode="json"))
            return out.data if out is not None else {}

        primary = intent_res.primary_intent
        target_state = memory.state

        if primary == IntentType.OPT_OUT_REQUEST:
            await _run_tool("requestOptOut", {"reason": "recipient_requested_opt_out"})
            memory.opted_out = True
            target_state = ConversationState.OPTED_OUT
            proposed_actions.append(
                ProposedAction(
                    action_id=f"act_{uuid.uuid4().hex[:8]}",
                    action_type="opt_out",
                    summary="Stop automated reminder calls (simulated).",
                    parameters={"opted_out": True},
                    status="simulated",
                    requires_confirmation=False,
                )
            )
        elif primary == IntentType.WRONG_NUMBER:
            target_state = ConversationState.COMPLETED
        elif primary == IntentType.CONVERSATION_ENDING:
            target_state = ConversationState.COMPLETED
        elif primary == IntentType.GREETING:
            target_state = (
                ConversationState.GREETING
                if memory.state == ConversationState.INITIALIZED
                else memory.state
            )
        elif primary == IntentType.RECIPIENT_VERIFICATION:
            data = await _run_tool(
                "verifyRecipient",
                {"confirmed": True, "verification_note": "verbal_confirmation_simulated"},
            )
            if data.get("verified"):
                memory.recipient_verified = True
                tool_ctx.recipient_verified = True
            target_state = ConversationState.INTENT_DISCOVERY
        elif primary in {
            IntentType.FEE_DISPUTE,
            IntentType.FINANCIAL_DIFFICULTY,
            IntentType.HUMAN_ASSISTANCE_REQUEST,
            IntentType.INSTALLMENT_REQUEST,
        }:
            category = (
                "dispute"
                if primary == IntentType.FEE_DISPUTE
                else "financial_difficulty"
                if primary == IntentType.FINANCIAL_DIFFICULTY
                else "human_request"
            )
            if primary == IntentType.FEE_DISPUTE:
                memory.dispute_status = "raised_needs_review"
                memory.dispute_reason = entities.dispute_reason or req.text[:200]
            memory.human_escalation_required = True
            await _run_tool("requestHumanSupport", {"category": category, "reason": req.text[:200]})
            target_state = ConversationState.HUMAN_ESCALATION
            proposed_actions.append(
                ProposedAction(
                    action_id=f"act_{uuid.uuid4().hex[:8]}",
                    action_type="human_escalation",
                    summary=f"Escalate {category} to human staff (simulated).",
                    parameters={"category": category},
                    status="simulated",
                    requires_confirmation=False,
                )
            )
            await self._emit(
                on_event,
                "conversation.escalated",
                {"category": category, "reason": req.text[:160]},
            )
        elif primary in {IntentType.FEE_AMOUNT_ENQUIRY, IntentType.DUE_DATE_ENQUIRY}:
            # Multi-intent support: if recipient also confirmed in the same utterance, verify first.
            if any(i.intent == IntentType.RECIPIENT_VERIFICATION for i in intent_res.intents):
                await _run_tool("verifyRecipient", {"confirmed": True})
                memory.recipient_verified = True
                tool_ctx.recipient_verified = True
            if memory.recipient_verified:
                tool_name = (
                    "getFeeStatus" if primary == IntentType.FEE_AMOUNT_ENQUIRY else "getDueDate"
                )
                data = await _run_tool(tool_name, {"student_ref": memory.synthetic_student_ref})
                tool_facts.update(data)
                if isinstance(data.get("pending_fee_inr"), (int, float)):
                    allowed_fee_amounts.add(float(data["pending_fee_inr"]))
                target_state = ConversationState.FEE_DISCUSSION
            else:
                target_state = ConversationState.RECIPIENT_VERIFICATION
        elif primary == IntentType.PAYMENT_LINK_REQUEST:
            if memory.recipient_verified:
                data = await _run_tool(
                    "requestPaymentLink",
                    {"student_ref": memory.synthetic_student_ref, "channel": "whatsapp"},
                )
                tool_facts.update(data)
                proposed_actions.append(
                    ProposedAction(
                        action_id=f"act_{uuid.uuid4().hex[:8]}",
                        action_type="payment_link",
                        summary="Queue simulated payment link request.",
                        parameters=data,
                        status="proposed",
                    )
                )
                target_state = ConversationState.ACTION_PROPOSED
            else:
                target_state = ConversationState.RECIPIENT_VERIFICATION
        elif primary == IntentType.PAYMENT_PROMISE:
            if entities.needs_confirmation:
                memory.pending_clarification = "confirm_payment_date_and_amount"
                target_state = ConversationState.CLARIFICATION_REQUIRED
            else:
                data = await _run_tool(
                    "proposePaymentPromise",
                    {
                        "promised_date_iso": entities.calendar_date_iso,
                        "amount_inr": entities.monetary_amount_inr,
                        "payment_method": entities.payment_method,
                        "note": entities.payment_promise_note,
                    },
                )
                tool_facts.update(data)
                proposed_actions.append(
                    ProposedAction(
                        action_id=f"act_{uuid.uuid4().hex[:8]}",
                        action_type="payment_promise",
                        summary="Proposed payment promise (simulated; requires confirmation).",
                        parameters=data,
                        status="proposed",
                    )
                )
                target_state = (
                    ConversationState.ACTION_PROPOSED
                    if memory.recipient_verified
                    else ConversationState.RECIPIENT_VERIFICATION
                )
        elif primary == IntentType.CALLBACK_REQUEST:
            data = await _run_tool(
                "proposeCallback",
                {
                    "preferred_date_iso": entities.calendar_date_iso,
                    "preferred_time": entities.preferred_callback_time,
                    "reason": "recipient_requested_callback",
                },
            )
            tool_facts.update(data)
            proposed_actions.append(
                ProposedAction(
                    action_id=f"act_{uuid.uuid4().hex[:8]}",
                    action_type="callback",
                    summary="Proposed callback (simulated).",
                    parameters=data,
                    status="proposed",
                )
            )
            target_state = ConversationState.ACTION_PROPOSED
        elif primary == IntentType.PAYMENT_ALREADY_COMPLETED:
            memory.pending_clarification = "staff_payment_verification"
            target_state = ConversationState.CLARIFICATION_REQUIRED
        elif primary == IntentType.UNKNOWN_INTENT:
            target_state = ConversationState.CLARIFICATION_REQUIRED

        if target_state != memory.state:
            try:
                memory.state = transition_conversation(
                    memory.state,
                    target_state,
                    recipient_verified=memory.recipient_verified,
                )
            except Exception:
                # Never allow an invalid state transition to disclose fee info.
                pass

        memory.proposed_actions.extend(proposed_actions)

        # 5. Generate reply (deterministic fast-path OR configured LLM provider)
        selected_provider_name = (
            req.provider or memory.provider_override or self._settings.voice_ai_llm_provider
        )
        llm_provider: LLMProvider = self._llm_registry.get(selected_provider_name)
        use_deterministic = (
            self._cost.can_use_fast_path(primary)
            or not llm_provider.is_available
            or selected_provider_name in ("none", "deterministic")
        )

        await self._emit(
            on_event,
            "response.started",
            {"session_id": session_id, "utterance_id": utterance_id},
        )

        ttft_ms: float | None = None
        used_provider_name = "deterministic"
        used_model_name = "policy_template_v1"
        raw_reply = ""

        if use_deterministic:
            raw_reply = _deterministic_reply(
                intent=primary,
                language=memory.language,
                policy=memory.policy,
                recipient_verified=memory.recipient_verified,
                tool_facts=tool_facts,
                needs_confirmation=entities.needs_confirmation,
            )
            usage = build_usage(
                provider="deterministic",
                model="policy_template_v1",
                prompt_tokens=estimate_tokens_from_text(req.text),
                completion_tokens=estimate_tokens_from_text(raw_reply),
                reported_by_provider=False,
            )
            ttft_ms = round((time.perf_counter() - started) * 1000, 2)
            await self._emit(on_event, "response.delta", {"delta": raw_reply})
        else:
            caps_fn = getattr(llm_provider, "capabilities", None)
            is_paid = bool(caps_fn().is_paid) if callable(caps_fn) else True
            try:
                self._cost.check_paid_budget(
                    institute_id=memory.institute_id,
                    session_tokens=memory.total_tokens,
                    session_cost_usd=memory.estimated_cost_usd,
                    is_paid_provider=is_paid,
                )
            except UsageLimitExceededError as exc:
                await self._emit(
                    on_event,
                    "conversation.error",
                    {"code": exc.code, "message": exc.message},
                )
                raise

            system_prompt = build_system_prompt(
                memory.policy,
                language=memory.language,
                recipient_verified=memory.recipient_verified,
                verified_facts_json=json.dumps(tool_facts, ensure_ascii=False),
            )
            context_messages = [
                LLMMessage(role="system", content=system_prompt),
                *memory.build_llm_context(
                    max_recent_turns=self._settings.voice_ai_context_max_turns,
                    max_chars=self._settings.voice_ai_context_max_chars,
                ),
            ]
            used_provider_name = llm_provider.name
            used_model_name = str(req.model or memory.model_override or getattr(llm_provider, "model", "unknown"))

            stream_fn = getattr(llm_provider, "stream_generate", None)
            final_usage: LLMUsage | None = None
            try:
                if callable(stream_fn):
                    chunks: list[str] = []
                    async for chunk in stream_fn(context_messages, max_tokens=180, temperature=0.2):
                        if chunk.delta:
                            if ttft_ms is None:
                                ttft_ms = round((time.perf_counter() - started) * 1000, 2)
                            chunks.append(chunk.delta)
                            # Provisional text is marked unvalidated until validation passes.
                            await self._emit(
                                on_event,
                                "response.delta",
                                {"delta": chunk.delta, "provisional": True},
                            )
                        if chunk.usage is not None:
                            final_usage = chunk.usage
                    raw_reply = "".join(chunks)
                else:
                    result = await llm_provider.generate(
                        context_messages, max_tokens=180, temperature=0.2
                    )
                    ttft_ms = round((time.perf_counter() - started) * 1000, 2)
                    raw_reply = result.text
                    final_usage = result.usage
            except asyncio.CancelledError:
                await self._emit(
                    on_event,
                    "conversation.error",
                    {"code": "RESPONSE_CANCELLED", "message": "Response superseded or cancelled."},
                )
                raise
            except ProviderUnavailableError as exc:
                # NEVER silently switch to a paid provider when a local/selected provider fails.
                await self._emit(
                    on_event,
                    "conversation.error",
                    {"code": exc.code, "message": exc.message},
                )
                raw_reply = _deterministic_reply(
                    intent=primary,
                    language=memory.language,
                    policy=memory.policy,
                    recipient_verified=memory.recipient_verified,
                    tool_facts=tool_facts,
                    needs_confirmation=entities.needs_confirmation,
                )
                used_provider_name = "deterministic_fallback"
                used_model_name = "policy_template_v1"
                final_usage = build_usage(
                    provider="deterministic",
                    model="policy_template_v1",
                    prompt_tokens=0,
                    completion_tokens=0,
                )

            usage = final_usage or build_usage(
                provider=used_provider_name,
                model=used_model_name,
                prompt_tokens=sum(estimate_tokens_from_text(m.content) for m in context_messages),
                completion_tokens=estimate_tokens_from_text(raw_reply),
                reported_by_provider=False,
            )

        # 6. Validate response BEFORE finalizing/forwarding for speech (Phase 4 TTS)
        validated_reply, validation = validate_response(
            raw_reply,
            max_length=min(memory.policy.max_response_length, self._settings.voice_ai_max_response_chars),
            language=memory.language,
            recipient_verified=memory.recipient_verified,
            allowed_fee_amounts=allowed_fee_amounts if allowed_fee_amounts else None,
        )
        sentences = split_sentences(validated_reply)
        await self._emit(
            on_event,
            "response.validated",
            {
                "passed": validation.passed,
                "fallback_used": validation.fallback_used,
                "violations": validation.violations,
                "sentences": sentences,
            },
        )

        # 7. Record usage, cost, and assistant turn
        latency_ms = round((time.perf_counter() - started) * 1000, 2)
        memory.total_prompt_tokens += usage.prompt_tokens
        memory.total_completion_tokens += usage.completion_tokens
        memory.total_tokens += usage.total_tokens
        memory.usage_sources.add(usage.source)
        memory.total_processing_ms += latency_ms
        if usage.estimated_cost_usd:
            memory.estimated_cost_usd += usage.estimated_cost_usd
            self._cost.record_cost(memory.institute_id, usage.estimated_cost_usd)

        memory.add_turn(
            ConversationTurn(
                turn_id=f"turn_{uuid.uuid4().hex[:8]}",
                role="assistant",
                content=validated_reply,
                language=memory.language,
                state_after=memory.state,
                deterministic=use_deterministic,
                provider=used_provider_name,
                model=used_model_name,
                usage=usage,
                latency_ms=latency_ms,
                ttft_ms=ttft_ms,
            )
        )

        await self._emit(on_event, "usage.updated", usage.model_dump(mode="json"))
        await self._emit(
            on_event,
            "response.completed",
            {
                "reply": validated_reply,
                "sentences": sentences,
                "state": memory.state.value,
                "provider": used_provider_name,
                "model": used_model_name,
                "latency_ms": latency_ms,
                "ttft_ms": ttft_ms,
            },
        )
        if memory.state in TERMINAL_CONVERSATION_STATES:
            await self._emit(
                on_event,
                "conversation.completed",
                {"state": memory.state.value, "session_id": session_id},
            )

        return ConversationMessageResponse(
            session_id=session_id,
            utterance_id=utterance_id,
            reply=validated_reply,
            sentences=sentences,
            state=memory.state,
            previous_state=previous_state,
            language=memory.language,
            intent_result=intent_res,
            entities=entities,
            injection_assessment=injection,
            tool_calls=tool_audits,
            proposed_actions=proposed_actions,
            validation=validation,
            deterministic=use_deterministic,
            provider=used_provider_name,
            model=used_model_name,
            usage=usage,
            latency_ms=latency_ms,
            ttft_ms=ttft_ms,
        )
