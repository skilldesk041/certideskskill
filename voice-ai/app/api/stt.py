"""Authenticated Speech-to-Text REST API endpoints."""

from __future__ import annotations

import base64

from fastapi import APIRouter, Depends, Request
from pydantic import BaseModel, Field

from app.api.deps import get_app_settings, get_provider_registry, get_rate_limiter
from app.core.config import Settings
from app.core.exceptions import VoiceAIError
from app.core.rate_limit import SlidingWindowRateLimiter
from app.core.security import get_current_principal
from app.engines.stt.audio import (
    SUPPORTED_INPUT_FORMATS,
    TARGET_SAMPLE_RATE_HZ,
    process_audio_bytes,
)
from app.engines.stt.hardware import summarize_hardware_dict
from app.engines.stt.vocabulary import DEFAULT_FEE_VOCABULARY_HINTS, LANGUAGE_MODES
from app.models.auth import AuthenticatedPrincipal
from app.providers.registry import ProviderRegistry
from app.services.metering import UsageMetric

router = APIRouter(prefix="/api/v1/stt", tags=["stt"])


class TranscribeRequest(BaseModel):
    audio_base64: str = Field(..., min_length=1)
    filename: str | None = Field(default=None, max_length=128)
    content_type: str | None = Field(default=None, max_length=64)
    sample_rate_hz: int = Field(default=TARGET_SAMPLE_RATE_HZ, ge=8000, le=48000)
    language: str = Field(default="auto", max_length=16)
    provider: str | None = Field(default=None, max_length=64)
    normalize_audio: bool = True
    session_id: str | None = Field(default=None, max_length=64)


@router.get("/providers")
async def list_stt_providers(
    providers: ProviderRegistry = Depends(get_provider_registry),
    _principal: AuthenticatedPrincipal = Depends(get_current_principal),
) -> dict[str, object]:
    reports: dict[str, dict[str, object]] = {}
    for name, adapter in providers.get_stt_providers().items():
        reports[name] = await adapter.health_check()
    return {"ok": True, "data": {"providers": reports}}


@router.get("/capabilities")
async def stt_capabilities(
    settings: Settings = Depends(get_app_settings),
    providers: ProviderRegistry = Depends(get_provider_registry),
    _principal: AuthenticatedPrincipal = Depends(get_current_principal),
) -> dict[str, object]:
    reports: dict[str, dict[str, object]] = {}
    for name, adapter in providers.get_stt_providers().items():
        reports[name] = await adapter.health_check()
    return {
        "ok": True,
        "data": {
            "supported_input_formats": sorted(SUPPORTED_INPUT_FORMATS),
            "internal_sample_rate_hz": TARGET_SAMPLE_RATE_HZ,
            "telephony_ready_sample_rate_hz": 8000,
            "supported_languages": list(LANGUAGE_MODES.keys()),
            "fee_vocabulary_hints": list(DEFAULT_FEE_VOCABULARY_HINTS),
            "max_audio_seconds": settings.voice_ai_stt_max_audio_seconds,
            "max_upload_bytes": settings.voice_ai_stt_max_upload_bytes,
            "paid_api_enabled": settings.voice_ai_stt_allow_paid_api,
            "active_provider": settings.voice_ai_stt_provider,
            "providers": reports,
            "hardware": summarize_hardware_dict(),
        },
    }


@router.get("/health")
async def stt_health(
    providers: ProviderRegistry = Depends(get_provider_registry),
    _principal: AuthenticatedPrincipal = Depends(get_current_principal),
) -> dict[str, object]:
    active = providers.get_stt()
    return {
        "ok": True,
        "data": {
            "active": await active.health_check(),
            "vad": await providers.get_vad().health_check(),
        },
    }


@router.get("/metrics")
async def stt_metrics(
    providers: ProviderRegistry = Depends(get_provider_registry),
    _principal: AuthenticatedPrincipal = Depends(get_current_principal),
) -> dict[str, object]:
    return {"ok": True, "data": await providers.stt_metrics.snapshot()}


@router.post("/transcribe")
async def transcribe_audio(
    payload: TranscribeRequest,
    request: Request,
    principal: AuthenticatedPrincipal = Depends(get_current_principal),
    settings: Settings = Depends(get_app_settings),
    providers: ProviderRegistry = Depends(get_provider_registry),
    rate_limiter: SlidingWindowRateLimiter = Depends(get_rate_limiter),
) -> dict[str, object]:
    client_host = request.client.host if request.client else "unknown"
    await rate_limiter.check(f"stt:{principal.uid}:{client_host}")

    try:
        raw_bytes = base64.b64decode(payload.audio_base64, validate=True)
    except Exception as exc:
        raise VoiceAIError(400, "INVALID_BASE64", "Invalid base64 audio payload.") from exc

    processed = process_audio_bytes(
        raw_bytes,
        filename=payload.filename,
        content_type=payload.content_type,
        input_sample_rate_hz=payload.sample_rate_hz,
        target_sample_rate_hz=TARGET_SAMPLE_RATE_HZ,
        max_duration_seconds=settings.voice_ai_stt_max_audio_seconds,
        max_bytes=settings.voice_ai_stt_max_upload_bytes,
        normalize=payload.normalize_audio,
    )

    provider = providers.get_stt(payload.provider)
    try:
        result = await provider.transcribe(
            processed.pcm16_bytes,
            sample_rate_hz=processed.sample_rate_hz,
            language_hint=payload.language,
        )
    except Exception:
        await providers.stt_metrics.record_failure()
        raise

    await providers.stt_metrics.record_success(result)
    await request.app.state.meter.record(
        UsageMetric(
            institute_id=principal.institute_id or "platform",
            session_id=payload.session_id or "direct_stt",
            metric_type="stt_audio_seconds",
            quantity=processed.duration_seconds,
            unit="seconds",
            provider=result.provider,
        )
    )

    return {
        "ok": True,
        "data": {
            "transcription": result.model_dump(mode="json"),
            "audio": {
                "duration_seconds": processed.duration_seconds,
                "source_format": processed.source_format,
                "source_sample_rate_hz": processed.source_sample_rate_hz,
                "source_channels": processed.source_channels,
                "target_sample_rate_hz": processed.sample_rate_hz,
                "rms_level": processed.rms_level,
                "peak_level": processed.peak_level,
                "is_clipped": processed.is_clipped,
                "normalized": processed.normalized,
            },
        },
    }
