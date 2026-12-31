"""Authenticated LLM provider discovery, capabilities, and health endpoints."""

from __future__ import annotations

from fastapi import APIRouter, Depends

from app.api.deps import get_provider_registry
from app.core.security import get_current_principal
from app.models.auth import AuthenticatedPrincipal
from app.providers.registry import ProviderRegistry

router = APIRouter(prefix="/api/v1/llm", tags=["llm"])


@router.get("/providers")
async def list_llm_providers(
    _principal: AuthenticatedPrincipal = Depends(get_current_principal),
    providers: ProviderRegistry = Depends(get_provider_registry),
) -> dict[str, object]:
    return {
        "ok": True,
        "data": {
            "default_provider": providers.llm_registry.get_default_name(),
            "providers": providers.llm_registry.list_providers(),
        },
    }


@router.get("/capabilities")
async def get_llm_capabilities(
    _principal: AuthenticatedPrincipal = Depends(get_current_principal),
    providers: ProviderRegistry = Depends(get_provider_registry),
) -> dict[str, object]:
    return {
        "ok": True,
        "data": {
            "providers": providers.llm_registry.list_capabilities(),
        },
    }


@router.get("/health")
async def get_llm_health(
    _principal: AuthenticatedPrincipal = Depends(get_current_principal),
    providers: ProviderRegistry = Depends(get_provider_registry),
) -> dict[str, object]:
    report = await providers.llm_registry.health_report()
    return {
        "ok": True,
        "data": {
            "default_provider": providers.llm_registry.get_default_name(),
            "providers": report,
        },
    }
