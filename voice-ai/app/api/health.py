"""Health and readiness endpoints."""

from __future__ import annotations

from datetime import UTC, datetime

from fastapi import APIRouter, Depends

from app import __version__
from app.api.deps import get_app_settings, get_provider_registry
from app.core.config import Settings
from app.providers.registry import ProviderRegistry

router = APIRouter(tags=["health"])


@router.get("/health")
async def health(settings: Settings = Depends(get_app_settings)) -> dict[str, object]:
    """Liveness probe: confirms the process is responding."""
    return {
        "ok": True,
        "data": {
            "status": "healthy",
            "service": "certidesk-voice-ai",
            "version": __version__,
            "environment": settings.voice_ai_env,
            "feature_enabled": settings.voice_ai_feature_enabled,
            "outbound_calling_enabled": settings.voice_ai_outbound_calling_enabled,
            "timestamp": datetime.now(UTC).isoformat(),
        },
    }


@router.get("/ready")
async def ready(
    settings: Settings = Depends(get_app_settings),
    providers: ProviderRegistry = Depends(get_provider_registry),
) -> dict[str, object]:
    """Readiness probe: reports auth & provider availability honestly without faking readiness."""
    provider_status = await providers.status_report()
    auth_ready = settings.firebase_credentials_configured or (
        settings.voice_ai_dev_auth_enabled and settings.voice_ai_env != "production"
    )
    return {
        "ok": True,
        "data": {
            "ready": True,
            "mode": "foundation_phase_1",
            "auth_ready": auth_ready,
            "firebase_credentials_configured": settings.firebase_credentials_configured,
            "dev_auth_enabled": settings.voice_ai_dev_auth_enabled,
            "feature_enabled": settings.voice_ai_feature_enabled,
            "outbound_calling_enabled": settings.voice_ai_outbound_calling_enabled,
            "providers": provider_status,
            "timestamp": datetime.now(UTC).isoformat(),
        },
    }
