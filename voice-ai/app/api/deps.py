"""FastAPI dependency accessors for application-scoped services."""

from __future__ import annotations

from fastapi import Request

from app.core.config import Settings
from app.core.rate_limit import SlidingWindowRateLimiter
from app.providers.registry import ProviderRegistry
from app.services.automation.engine import FeeAutomationEngine
from app.services.conversation.orchestrator import ConversationOrchestrator
from app.services.session_manager import SessionManager
from app.services.studio.store import StudioStore


def get_app_settings(request: Request) -> Settings:
    return request.app.state.settings  # type: ignore[no-any-return]


def get_provider_registry(request: Request) -> ProviderRegistry:
    return request.app.state.providers  # type: ignore[no-any-return]


def get_session_manager(request: Request) -> SessionManager:
    return request.app.state.sessions  # type: ignore[no-any-return]


def get_rate_limiter(request: Request) -> SlidingWindowRateLimiter:
    return request.app.state.rate_limiter  # type: ignore[no-any-return]


def get_conversation_orchestrator(request: Request) -> ConversationOrchestrator:
    return request.app.state.orchestrator  # type: ignore[no-any-return]


def get_studio_store(request: Request) -> StudioStore:
    return request.app.state.studio  # type: ignore[no-any-return]


def get_automation_engine(request: Request) -> FeeAutomationEngine:
    return request.app.state.automation  # type: ignore[no-any-return]
