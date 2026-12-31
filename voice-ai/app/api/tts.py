"""Authenticated Text-to-Speech (TTS) REST API endpoints."""

from __future__ import annotations

import base64

from fastapi import APIRouter, Depends, Request
from pydantic import BaseModel, Field

from app.api.deps import get_app_settings, get_provider_registry, get_rate_limiter
from app.core.config import Settings
from app.core.exceptions import VoiceAIError
from app.core.rate_limit import SlidingWindowRateLimiter
from app.core.security import get_current_principal
from app.engines.tts.base import VoiceConfig
from app.engines.tts.cache import build_cache_key
from app.engines.tts.normalizer import normalize_for_speech, split_sentences
from app.models.auth import AuthenticatedPrincipal
from app.providers.registry import ProviderRegistry
from app.services.metering import UsageMetric

router = APIRouter(prefix="/api/v1/tts", tags=["tts"])


class SynthesizeRequest(BaseModel):
    text: str = Field(..., min_length=1, max_length=4000)
    provider: str | None = Field(default=None, max_length=64)
    session_id: str | None = Field(default=None, max_length=64)
    allow_cache: bool = True
    voice_config: VoiceConfig = Field(default_factory=VoiceConfig)


class PreviewRequest(BaseModel):
    text: str = Field(..., min_length=1, max_length=1000)
    language: str = Field(default="hinglish", max_length=16)


class CancelRequest(BaseModel):
    session_id: str = Field(..., min_length=1, max_length=64)


class DictionaryEntryRequest(BaseModel):
    term: str = Field(..., min_length=1, max_length=64)
    replacement: str = Field(..., min_length=1, max_length=128)


@router.get("/providers")
async def list_tts_providers(
    providers: ProviderRegistry = Depends(get_provider_registry),
    _principal: AuthenticatedPrincipal = Depends(get_current_principal),
) -> dict[str, object]:
    reports: dict[str, dict[str, object]] = {}
    for name, adapter in providers.tts_manager.providers.items():
        reports[name] = await adapter.health_check()
    return {"ok": True, "data": {"providers": reports}}


@router.get("/voices")
async def list_tts_voices(
    provider: str | None = None,
    providers: ProviderRegistry = Depends(get_provider_registry),
    _principal: AuthenticatedPrincipal = Depends(get_current_principal),
) -> dict[str, object]:
    voices: list[dict[str, object]] = []
    targets = (
        {provider: providers.tts_manager.providers[provider]}
        if provider and provider in providers.tts_manager.providers
        else providers.tts_manager.providers
    )
    for adapter in targets.values():
        for voice in await adapter.list_voices():
            voices.append(voice.model_dump())
    return {"ok": True, "data": {"voices": voices}}


@router.get("/capabilities")
async def tts_capabilities(
    settings: Settings = Depends(get_app_settings),
    providers: ProviderRegistry = Depends(get_provider_registry),
    _principal: AuthenticatedPrincipal = Depends(get_current_principal),
) -> dict[str, object]:
    reports: dict[str, dict[str, object]] = {}
    for name, adapter in providers.tts_manager.providers.items():
        reports[name] = await adapter.health_check()
    return {
        "ok": True,
        "data": {
            "active_provider": settings.voice_ai_tts_provider,
            "supported_languages": ["en", "hi", "hinglish", "en-IN", "hi-IN"],
            "supported_output_formats": ["wav", "pcm16", "mp3"],
            "max_chars": settings.voice_ai_tts_max_chars,
            "paid_api_enabled": settings.voice_ai_tts_allow_paid_api,
            "recording_enabled": False,
            "outbound_calling_enabled": settings.voice_ai_outbound_calling_enabled,
            "providers": reports,
        },
    }


@router.get("/health")
async def tts_health(
    providers: ProviderRegistry = Depends(get_provider_registry),
    _principal: AuthenticatedPrincipal = Depends(get_current_principal),
) -> dict[str, object]:
    return {
        "ok": True,
        "data": {
            "active": await providers.get_tts().health_check(),
            "cache": providers.tts_manager.cache.stats(),
        },
    }


@router.get("/metrics")
async def tts_metrics(
    providers: ProviderRegistry = Depends(get_provider_registry),
    _principal: AuthenticatedPrincipal = Depends(get_current_principal),
) -> dict[str, object]:
    snapshot = await providers.tts_manager.metrics.snapshot(providers.tts_manager.cache)
    return {"ok": True, "data": snapshot}


@router.post("/preview")
async def preview_normalization(
    payload: PreviewRequest,
    principal: AuthenticatedPrincipal = Depends(get_current_principal),
    providers: ProviderRegistry = Depends(get_provider_registry),
) -> dict[str, object]:
    institute_id = principal.institute_id or "platform"
    dictionary = providers.tts_manager.pronunciation.get(institute_id)
    normalized = normalize_for_speech(
        payload.text,
        language=payload.language,
        pronunciation_overrides=dictionary.entries,
    )
    return {
        "ok": True,
        "data": {
            **normalized.model_dump(),
            "sentences": split_sentences(normalized.normalized_text),
            "dictionary_version": dictionary.version,
        },
    }


@router.post("/synthesize")
async def synthesize_speech(
    payload: SynthesizeRequest,
    request: Request,
    principal: AuthenticatedPrincipal = Depends(get_current_principal),
    settings: Settings = Depends(get_app_settings),
    providers: ProviderRegistry = Depends(get_provider_registry),
    rate_limiter: SlidingWindowRateLimiter = Depends(get_rate_limiter),
) -> dict[str, object]:
    client_host = request.client.host if request.client else "unknown"
    await rate_limiter.check(f"tts:{principal.uid}:{client_host}")

    if len(payload.text) > settings.voice_ai_tts_max_chars:
        raise VoiceAIError(
            400,
            "TEXT_TOO_LONG",
            f"Text exceeds maximum allowed length of {settings.voice_ai_tts_max_chars} chars.",
        )

    institute_id = principal.institute_id or "platform"
    dictionary = providers.tts_manager.pronunciation.get(institute_id)
    norm = normalize_for_speech(
        payload.text,
        language=payload.voice_config.language,
        pronunciation_overrides=dictionary.entries,
    )

    provider = providers.get_tts(payload.provider)
    cache_key = build_cache_key(
        provider=provider.name,
        model=None,
        voice_id=payload.voice_config.voice_id,
        language=payload.voice_config.language,
        normalized_text=norm.normalized_text,
        config=payload.voice_config,
        dictionary_version=dictionary.version,
    )

    if payload.allow_cache:
        cached = providers.tts_manager.cache.get(cache_key)
        if cached is not None:
            await providers.tts_manager.metrics.record_success(cached)
            return {
                "ok": True,
                "data": {
                    "audio_base64": base64.b64encode(cached.audio_bytes).decode("ascii"),
                    **cached.model_dump(exclude={"audio_bytes"}),
                },
            }

    try:
        result = await provider.synthesize(
            norm.normalized_text,
            voice_id=payload.voice_config.voice_id,
            language=payload.voice_config.language,
            config=payload.voice_config,
        )
    except Exception:
        await providers.tts_manager.metrics.record_failure()
        raise

    result = result.model_copy(
        update={
            "raw_text": payload.text,
            "normalized_text": norm.normalized_text,
            "characters": len(norm.normalized_text),
            "financial_verification_required": norm.contains_financial_value,
        }
    )

    if payload.allow_cache:
        providers.tts_manager.cache.put(
            cache_key, result, normalized_text=norm.normalized_text
        )

    await providers.tts_manager.metrics.record_success(result)
    await request.app.state.meter.record(
        UsageMetric(
            institute_id=institute_id,
            session_id=payload.session_id or "direct_tts",
            metric_type="tts_characters",
            quantity=float(result.characters),
            unit="chars",
            provider=result.provider,
        )
    )

    return {
        "ok": True,
        "data": {
            "audio_base64": base64.b64encode(result.audio_bytes).decode("ascii"),
            **result.model_dump(exclude={"audio_bytes"}),
        },
    }


@router.post("/cancel")
async def cancel_synthesis(
    payload: CancelRequest,
    providers: ProviderRegistry = Depends(get_provider_registry),
    _principal: AuthenticatedPrincipal = Depends(get_current_principal),
) -> dict[str, object]:
    cancelled = await providers.tts_manager.cancel_session(payload.session_id)
    return {
        "ok": True,
        "data": {"session_id": payload.session_id, "cancelled": cancelled},
    }
