"""Service capabilities and safe configuration diagnostics endpoint."""

from __future__ import annotations

from fastapi import APIRouter, Depends

from app import __version__
from app.api.deps import get_app_settings, get_provider_registry
from app.core.config import Settings
from app.models.session import SessionState
from app.providers.registry import ProviderRegistry

router = APIRouter(prefix="/api/v1", tags=["capabilities"])


@router.get("/capabilities")
async def get_capabilities(
    settings: Settings = Depends(get_app_settings),
    providers: ProviderRegistry = Depends(get_provider_registry),
) -> dict[str, object]:
    """Describe available features, session states, and honest provider states."""
    provider_status = await providers.status_report()
    return {
        "ok": True,
        "data": {
            "service": "certidesk-voice-ai",
            "version": __version__,
            "phase": 1,
            "feature_enabled": settings.voice_ai_feature_enabled,
            "outbound_calling_enabled": settings.voice_ai_outbound_calling_enabled,
            "real_calls_permitted": False,
            "session_states": [state.value for state in SessionState],
            "providers": provider_status,
            "configuration": settings.safe_public_summary(),
        },
    }
