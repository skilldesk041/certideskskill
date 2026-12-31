"""FastAPI application factory and lifespan management."""

from __future__ import annotations

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app import __version__
from app.api import (
    automation,
    billing,
    capabilities,
    control_centre,
    conversations,
    health,
    llm,
    payments,
    sessions,
    stt,
    studio,
    telephony,
    tts,
    ws,
)
from app.core.config import Settings, get_settings
from app.core.exceptions import VoiceAIError
from app.core.logging import configure_logging, get_logger
from app.core.rate_limit import SlidingWindowRateLimiter
from app.providers.registry import ProviderRegistry
from app.repositories.session_store import InMemorySessionRepository
from app.services.audit import StructuredAuditLogger
from app.services.automation.engine import FeeAutomationEngine
from app.services.conversation.orchestrator import ConversationOrchestrator
from app.services.memory import InMemoryConversationStore
from app.services.metering import StructuredLogUsageMeter
from app.services.safety import DefaultCallingSafetyPolicy
from app.services.session_manager import SessionManager
from app.payments.engine import PaymentReconciliationEngine
from app.control_centre.service import ControlCentreService
from app.billing.engine import MultiTenantBillingEngine
from app.telephony.gateway import TelephonyGateway
from app.services.studio.store import StudioStore

logger = get_logger("voice_ai.main")


def create_app(settings_override: Settings | None = None) -> FastAPI:
    settings = settings_override or get_settings()
    configure_logging(settings.voice_ai_log_level)

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        logger.info(
            "Starting CertiDesk Voice AI service (env=%s, outbound=%s)",
            settings.voice_ai_env,
            settings.voice_ai_outbound_calling_enabled,
        )
        yield
        cleaned = await app.state.sessions.cleanup_expired_sessions()
        await app.state.providers.aclose()
        logger.info("Shutting down CertiDesk Voice AI service (cleaned_sessions=%d)", cleaned)

    app = FastAPI(
        title="CertiDesk Voice AI Service",
        version=__version__,
        description="Modular AI Voice Automation foundation integrated with CertiDesk.",
        lifespan=lifespan,
        docs_url="/docs" if settings.voice_ai_env != "production" else None,
        redoc_url=None,
    )

    app.state.settings = settings
    app.state.providers = ProviderRegistry(settings)
    app.state.repository = InMemorySessionRepository()
    app.state.memory = InMemoryConversationStore()
    app.state.audit = StructuredAuditLogger()
    app.state.meter = StructuredLogUsageMeter()
    app.state.safety = DefaultCallingSafetyPolicy(
        outbound_calling_enabled=settings.voice_ai_outbound_calling_enabled
    )
    app.state.telephony = TelephonyGateway(settings)
    app.state.payments = PaymentReconciliationEngine(
        webhook_secret=settings.payment_webhook_secret
    )
    app.state.control_centre = ControlCentreService()
    app.state.billing = MultiTenantBillingEngine()
    app.state.rate_limiter = SlidingWindowRateLimiter(
        max_requests=settings.voice_ai_rate_limit_requests,
        window_seconds=settings.voice_ai_rate_limit_window_seconds,
    )
    app.state.sessions = SessionManager(
        settings=settings,
        repository=app.state.repository,
        memory=app.state.memory,
        audit_logger=app.state.audit,
        usage_meter=app.state.meter,
    )
    app.state.orchestrator = ConversationOrchestrator(
        settings=settings,
        llm_registry=app.state.providers.llm_registry,
    )
    app.state.studio = StudioStore(
        daily_budget_usd=settings.voice_ai_institute_daily_budget_usd
    )
    app.state.automation = FeeAutomationEngine(
        daily_budget_usd=settings.voice_ai_institute_daily_budget_usd
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.allowed_origins_list,
        allow_credentials=True,
        allow_methods=["GET", "POST", "DELETE", "OPTIONS"],
        allow_headers=["Authorization", "Content-Type"],
    )

    @app.exception_handler(VoiceAIError)
    async def handle_voice_ai_error(_request: Request, exc: VoiceAIError) -> JSONResponse:
        headers: dict[str, str] = {}
        if exc.status_code == 429 and "retry_after_seconds" in exc.details:
            headers["Retry-After"] = str(exc.details["retry_after_seconds"])
        return JSONResponse(
            status_code=exc.status_code,
            headers=headers,
            content={
                "ok": False,
                "error": {
                    "code": exc.code,
                    "message": exc.message,
                    "details": exc.details,
                },
            },
        )

    @app.exception_handler(RequestValidationError)
    async def handle_validation_error(
        _request: Request,
        exc: RequestValidationError,
    ) -> JSONResponse:
        return JSONResponse(
            status_code=422,
            content={
                "ok": False,
                "error": {
                    "code": "VALIDATION_ERROR",
                    "message": "Invalid request payload.",
                    "details": {"error_count": len(exc.errors())},
                },
            },
        )

    @app.exception_handler(Exception)
    async def handle_unexpected_error(_request: Request, exc: Exception) -> JSONResponse:
        logger.exception("Unhandled error: %s", type(exc).__name__)
        return JSONResponse(
            status_code=500,
            content={
                "ok": False,
                "error": {
                    "code": "INTERNAL_ERROR",
                    "message": "An unexpected server error occurred.",
                    "details": {},
                },
            },
        )

    app.include_router(health.router)
    app.include_router(capabilities.router)
    app.include_router(sessions.router)
    app.include_router(stt.router)
    app.include_router(tts.router)
    app.include_router(llm.router)
    app.include_router(conversations.router)
    app.include_router(studio.router)
    app.include_router(automation.router)
    app.include_router(telephony.router)
    app.include_router(payments.router)
    app.include_router(control_centre.router)
    app.include_router(billing.router)
    app.include_router(ws.router)

    return app


app = create_app()
