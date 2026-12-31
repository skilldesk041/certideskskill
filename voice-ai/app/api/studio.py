"""Authenticated Phase 5 Voice Studio & Simulated Call Playground REST APIs."""

from __future__ import annotations

from fastapi import APIRouter, Depends, Request, status

from app.api.deps import get_conversation_orchestrator, get_rate_limiter, get_studio_store
from app.core.rate_limit import SlidingWindowRateLimiter
from app.core.security import get_current_principal
from app.models.auth import AuthenticatedPrincipal
from app.models.conversation import CreateConversationRequest, SendMessageRequest
from app.models.studio import (
    CreateAgentRequest,
    CreateKnowledgeRequest,
    CreateRuleRequest,
    CreateScenarioRequest,
    CreateSimulationRequest,
    SimulationActionRequest,
    UpdateAgentRequest,
)
from app.services.conversation.orchestrator import ConversationOrchestrator
from app.services.studio.store import StudioStore

router = APIRouter(prefix="/api/v1", tags=["voice-studio"])


def _rate_key(principal: AuthenticatedPrincipal, request: Request) -> str:
    host = request.client.host if request.client else "unknown"
    return f"studio:{principal.uid}:{host}"


# --- Agents ---


@router.get("/agents")
async def list_agents(
    principal: AuthenticatedPrincipal = Depends(get_current_principal),
    store: StudioStore = Depends(get_studio_store),
) -> dict[str, object]:
    return {"ok": True, "data": [a.model_dump(mode="json") for a in store.list_agents(principal)]}


@router.post("/agents", status_code=status.HTTP_201_CREATED)
async def create_agent(
    payload: CreateAgentRequest,
    request: Request,
    principal: AuthenticatedPrincipal = Depends(get_current_principal),
    store: StudioStore = Depends(get_studio_store),
    limiter: SlidingWindowRateLimiter = Depends(get_rate_limiter),
) -> dict[str, object]:
    await limiter.check(_rate_key(principal, request))
    agent = store.create_agent(principal, payload)
    return {"ok": True, "data": agent.model_dump(mode="json")}


@router.get("/agents/{agent_id}")
async def get_agent(
    agent_id: str,
    principal: AuthenticatedPrincipal = Depends(get_current_principal),
    store: StudioStore = Depends(get_studio_store),
) -> dict[str, object]:
    return {"ok": True, "data": store.get_agent(principal, agent_id).model_dump(mode="json")}


@router.patch("/agents/{agent_id}")
async def update_agent(
    agent_id: str,
    payload: UpdateAgentRequest,
    principal: AuthenticatedPrincipal = Depends(get_current_principal),
    store: StudioStore = Depends(get_studio_store),
) -> dict[str, object]:
    updated = store.update_agent(principal, agent_id, payload)
    return {"ok": True, "data": updated.model_dump(mode="json")}


@router.post("/agents/{agent_id}/test")
async def test_agent(
    agent_id: str,
    payload: SendMessageRequest,
    principal: AuthenticatedPrincipal = Depends(get_current_principal),
    store: StudioStore = Depends(get_studio_store),
    orchestrator: ConversationOrchestrator = Depends(get_conversation_orchestrator),
) -> dict[str, object]:
    agent = store.get_agent(principal, agent_id)
    conv = await orchestrator.create_conversation(
        principal,
        CreateConversationRequest(
            institute_id=agent.institute_id,
            provider=(None if agent.llm_provider == "deterministic" else agent.llm_provider),
        ),
    )
    resp = await orchestrator.process_message(principal, conv.session_id, payload)
    return {"ok": True, "data": resp.model_dump(mode="json")}


# --- Conversation Rules ---


@router.get("/conversation-rules")
async def list_rules(
    principal: AuthenticatedPrincipal = Depends(get_current_principal),
    store: StudioStore = Depends(get_studio_store),
) -> dict[str, object]:
    return {"ok": True, "data": [r.model_dump(mode="json") for r in store.list_rules(principal)]}


@router.post("/conversation-rules", status_code=status.HTTP_201_CREATED)
async def create_rule(
    payload: CreateRuleRequest,
    principal: AuthenticatedPrincipal = Depends(get_current_principal),
    store: StudioStore = Depends(get_studio_store),
) -> dict[str, object]:
    return {"ok": True, "data": store.create_rule(principal, payload).model_dump(mode="json")}


@router.post("/conversation-rules/validate")
async def validate_rules(
    principal: AuthenticatedPrincipal = Depends(get_current_principal),
    store: StudioStore = Depends(get_studio_store),
) -> dict[str, object]:
    return {"ok": True, "data": store.validate_rules(principal).model_dump(mode="json")}


# --- Knowledge Base ---


@router.get("/knowledge-base")
async def list_knowledge(
    approved_only: bool = False,
    principal: AuthenticatedPrincipal = Depends(get_current_principal),
    store: StudioStore = Depends(get_studio_store),
) -> dict[str, object]:
    entries = store.list_knowledge(principal, approved_only=approved_only)
    return {"ok": True, "data": [k.model_dump(mode="json") for k in entries]}


@router.post("/knowledge-base", status_code=status.HTTP_201_CREATED)
async def create_knowledge(
    payload: CreateKnowledgeRequest,
    principal: AuthenticatedPrincipal = Depends(get_current_principal),
    store: StudioStore = Depends(get_studio_store),
) -> dict[str, object]:
    return {"ok": True, "data": store.create_knowledge(principal, payload).model_dump(mode="json")}


# --- Simulated Calls ---


@router.post("/simulations", status_code=status.HTTP_201_CREATED)
async def create_simulation(
    payload: CreateSimulationRequest,
    request: Request,
    principal: AuthenticatedPrincipal = Depends(get_current_principal),
    store: StudioStore = Depends(get_studio_store),
    limiter: SlidingWindowRateLimiter = Depends(get_rate_limiter),
) -> dict[str, object]:
    await limiter.check(_rate_key(principal, request))
    return {"ok": True, "data": store.create_simulation(principal, payload).model_dump(mode="json")}


@router.get("/simulations/{sim_id}")
async def get_simulation(
    sim_id: str,
    principal: AuthenticatedPrincipal = Depends(get_current_principal),
    store: StudioStore = Depends(get_studio_store),
) -> dict[str, object]:
    return {"ok": True, "data": store.get_simulation(principal, sim_id).model_dump(mode="json")}


@router.post("/simulations/{sim_id}/action")
async def simulation_action(
    sim_id: str,
    payload: SimulationActionRequest,
    principal: AuthenticatedPrincipal = Depends(get_current_principal),
    store: StudioStore = Depends(get_studio_store),
) -> dict[str, object]:
    rec = store.apply_simulation_action(principal, sim_id, payload)
    return {"ok": True, "data": rec.model_dump(mode="json")}


@router.post("/simulations/{sim_id}/end")
async def end_simulation(
    sim_id: str,
    principal: AuthenticatedPrincipal = Depends(get_current_principal),
    store: StudioStore = Depends(get_studio_store),
) -> dict[str, object]:
    rec = store.apply_simulation_action(
        principal, sim_id, SimulationActionRequest(action="end")
    )
    return {"ok": True, "data": rec.model_dump(mode="json")}


# --- Test Scenarios ---


@router.get("/test-scenarios")
async def list_scenarios(
    principal: AuthenticatedPrincipal = Depends(get_current_principal),
    store: StudioStore = Depends(get_studio_store),
) -> dict[str, object]:
    return {"ok": True, "data": [s.model_dump(mode="json") for s in store.list_scenarios(principal)]}


@router.post("/test-scenarios", status_code=status.HTTP_201_CREATED)
async def create_scenario(
    payload: CreateScenarioRequest,
    principal: AuthenticatedPrincipal = Depends(get_current_principal),
    store: StudioStore = Depends(get_studio_store),
) -> dict[str, object]:
    return {"ok": True, "data": store.create_scenario(principal, payload).model_dump(mode="json")}


@router.post("/test-scenarios/{scenario_id}/run")
async def run_scenario(
    scenario_id: str,
    principal: AuthenticatedPrincipal = Depends(get_current_principal),
    store: StudioStore = Depends(get_studio_store),
    orchestrator: ConversationOrchestrator = Depends(get_conversation_orchestrator),
) -> dict[str, object]:
    result = await store.run_scenario(principal, scenario_id, orchestrator)
    return {"ok": True, "data": result.model_dump(mode="json")}


# --- Session History & Usage ---


@router.get("/session-history")
async def list_session_history(
    principal: AuthenticatedPrincipal = Depends(get_current_principal),
    store: StudioStore = Depends(get_studio_store),
) -> dict[str, object]:
    return {"ok": True, "data": [h.model_dump(mode="json") for h in store.list_history(principal)]}


@router.delete("/session-history/{session_id}")
async def delete_session_history(
    session_id: str,
    principal: AuthenticatedPrincipal = Depends(get_current_principal),
    store: StudioStore = Depends(get_studio_store),
) -> dict[str, object]:
    deleted = store.delete_history(principal, session_id)
    return {"ok": True, "data": {"deleted": deleted, "session_id": session_id}}


@router.get("/usage/summary")
async def get_usage_summary(
    principal: AuthenticatedPrincipal = Depends(get_current_principal),
    store: StudioStore = Depends(get_studio_store),
) -> dict[str, object]:
    return {"ok": True, "data": store.usage_summary(principal).model_dump(mode="json")}
