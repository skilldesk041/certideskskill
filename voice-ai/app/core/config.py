"""Secure typed configuration loaded from environment variables."""

from __future__ import annotations

from functools import lru_cache
from typing import Literal

from pydantic import Field, field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Voice AI service configuration with safe defaults (outbound calling disabled)."""

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
        case_sensitive=False,
    )

    voice_ai_env: Literal["development", "test", "production"] = "development"
    voice_ai_host: str = "127.0.0.1"
    voice_ai_port: int = Field(default=8090, ge=1, le=65535)
    voice_ai_log_level: Literal["DEBUG", "INFO", "WARNING", "ERROR"] = "INFO"

    # Feature flags: disabled by default in Phase 1
    voice_ai_feature_enabled: bool = False
    voice_ai_outbound_calling_enabled: bool = False

    # Development-only signed auth tokens (strictly disallowed in production)
    voice_ai_dev_auth_enabled: bool = False
    voice_ai_dev_auth_secret: str | None = None

    # Firebase Admin SDK (reuses existing CertiDesk project)
    firebase_project_id: str = "certidesk2-deb79"
    firebase_client_email: str | None = None
    firebase_private_key: str | None = None

    # Strict CORS origins (comma-separated string in env)
    voice_ai_allowed_origins: str = "http://localhost:3000"

    # Modular provider selections ("none" returns explicit unavailable state)
    voice_ai_stt_provider: str = "none"
    voice_ai_tts_provider: str = "none"
    voice_ai_llm_provider: str = "none"
    voice_ai_vad_provider: str = "none"
    voice_ai_telephony_provider: str = "none"

    # Session and concurrency limits
    voice_ai_max_concurrent_sessions: int = Field(default=10, ge=1, le=1000)
    voice_ai_max_concurrent_sessions_per_institute: int = Field(default=3, ge=1, le=100)
    voice_ai_session_max_duration_seconds: int = Field(default=300, ge=10, le=3600)
    voice_ai_session_idle_timeout_seconds: int = Field(default=120, ge=10, le=1800)

    # Rate limits
    voice_ai_rate_limit_requests: int = Field(default=60, ge=1, le=10000)
    voice_ai_rate_limit_window_seconds: int = Field(default=60, ge=1, le=3600)

    # WebSocket limits
    voice_ai_ws_max_message_bytes: int = Field(default=65536, ge=1024, le=1048576)
    voice_ai_ws_heartbeat_seconds: int = Field(default=30, ge=5, le=120)

    # Phase 2: Speech-to-Text (STT) & VAD configuration
    voice_ai_stt_model: str = "tiny"
    voice_ai_stt_device: str = "cpu"
    voice_ai_stt_compute_type: str = "int8"
    voice_ai_stt_local_files_only: bool = True
    voice_ai_stt_cpu_threads: int = Field(default=2, ge=1, le=32)
    voice_ai_stt_idle_unload_seconds: int = Field(default=300, ge=30, le=3600)
    voice_ai_stt_max_concurrency: int = Field(default=1, ge=1, le=16)
    voice_ai_stt_timeout_seconds: float = Field(default=30.0, gt=1.0, le=120.0)
    voice_ai_stt_max_audio_seconds: float = Field(default=60.0, gt=1.0, le=300.0)
    voice_ai_stt_max_upload_bytes: int = Field(default=10 * 1024 * 1024, ge=1024, le=50 * 1024 * 1024)
    voice_ai_stt_allow_paid_api: bool = False
    voice_ai_stt_cloud_model: str = "whisper-1"
    voice_ai_vad_threshold: float = Field(default=0.015, gt=0.001, le=0.5)
    voice_ai_vad_silence_timeout_ms: int = Field(default=800, ge=200, le=5000)

    # Phase 4: Text-to-Speech (TTS) configuration (paid providers strictly opt-in)
    voice_ai_tts_allow_paid_api: bool = False
    voice_ai_tts_max_chars: int = Field(default=600, ge=50, le=4000)
    voice_ai_tts_max_concurrency: int = Field(default=1, ge=1, le=16)
    voice_ai_tts_timeout_seconds: float = Field(default=20.0, gt=1.0, le=120.0)
    voice_ai_tts_cache_max_entries: int = Field(default=128, ge=1, le=2048)
    voice_ai_tts_cache_ttl_seconds: int = Field(default=3600, ge=60, le=86400)
    voice_ai_piper_model_path: str | None = None
    sarvam_api_key: str | None = None
    sarvam_tts_model: str = "bulbul:v2"
    openai_tts_model: str = "tts-1"
    elevenlabs_api_key: str | None = None
    elevenlabs_model: str = "eleven_multilingual_v2"
    elevenlabs_voice_id: str | None = None
    azure_speech_key: str | None = None
    azure_speech_region: str | None = None

    # Phase 7: Telephony gateway credentials (sandbox-only by default, zero auto-purchase)
    telephony_webhook_secret: str | None = None
    exotel_sid: str | None = None
    exotel_api_key: str | None = None
    exotel_api_token: str | None = None
    knowlarity_api_key: str | None = None
    twilio_account_sid: str | None = None
    twilio_auth_token: str | None = None

    # Phase 9: Payment webhook secret (test mode only by default)
    payment_webhook_secret: str | None = None

    # Phase 3: LLM provider credentials and configuration (never hardcode secrets)
    voice_ai_llm_timeout_seconds: float = Field(default=20.0, gt=1.0, le=120.0)
    gemini_api_key: str | None = None
    gemini_model: str = "gemini-2.0-flash"
    openai_api_key: str | None = None
    openai_model: str = "gpt-4o-mini"
    openai_compat_api_key: str | None = None
    openai_compat_base_url: str = "https://api.openai.com/v1"
    openai_compat_model: str = "gpt-4o-mini"
    openai_compat_is_paid: bool = True
    ollama_base_url: str = "http://127.0.0.1:11434"
    ollama_model: str = "qwen2.5:3b"

    # Phase 3: Conversation intelligence & cost guardrails
    voice_ai_default_timezone: str = "Asia/Kolkata"
    voice_ai_default_language: Literal["en", "hi", "hinglish"] = "hinglish"
    voice_ai_context_max_turns: int = Field(default=8, ge=2, le=40)
    voice_ai_context_max_chars: int = Field(default=4000, ge=500, le=20000)
    voice_ai_max_response_chars: int = Field(default=360, ge=80, le=1500)
    voice_ai_max_session_tokens: int = Field(default=6000, ge=200, le=100000)
    voice_ai_max_session_budget_usd: float = Field(default=0.05, ge=0.0, le=10.0)
    voice_ai_institute_daily_budget_usd: float = Field(default=1.0, ge=0.0, le=100.0)
    voice_ai_tool_timeout_seconds: float = Field(default=5.0, gt=0.1, le=30.0)

    @field_validator("firebase_private_key", mode="before")
    @classmethod
    def normalize_private_key(cls, value: str | None) -> str | None:
        if not value:
            return None
        cleaned = value.strip()
        if (cleaned.startswith('"') and cleaned.endswith('"')) or (
            cleaned.startswith("'") and cleaned.endswith("'")
        ):
            cleaned = cleaned[1:-1].strip()
        return cleaned.replace("\\n", "\n") if cleaned else None

    @field_validator(
        "voice_ai_stt_provider",
        "voice_ai_tts_provider",
        "voice_ai_llm_provider",
        "voice_ai_vad_provider",
        "voice_ai_telephony_provider",
        mode="before",
    )
    @classmethod
    def normalize_provider_name(cls, value: str | None) -> str:
        if not value:
            return "none"
        return value.strip().lower() or "none"

    @model_validator(mode="after")
    def validate_safety_invariants(self) -> Settings:
        if self.voice_ai_env == "production" and self.voice_ai_dev_auth_enabled:
            raise ValueError("VOICE_AI_DEV_AUTH_ENABLED cannot be true in production.")
        if self.voice_ai_dev_auth_enabled and (
            not self.voice_ai_dev_auth_secret or len(self.voice_ai_dev_auth_secret) < 16
        ):
            raise ValueError(
                "VOICE_AI_DEV_AUTH_SECRET must be at least 16 characters when dev auth is enabled."
            )
        if self.voice_ai_max_concurrent_sessions_per_institute > (
            self.voice_ai_max_concurrent_sessions
        ):
            raise ValueError(
                "Per-institute concurrency limit cannot exceed global concurrency limit."
            )
        return self

    @property
    def allowed_origins_list(self) -> list[str]:
        origins = [o.strip() for o in self.voice_ai_allowed_origins.split(",") if o.strip()]
        if self.voice_ai_env == "production":
            origins = [o for o in origins if o != "*"]
        return origins

    @property
    def firebase_credentials_configured(self) -> bool:
        return bool(self.firebase_client_email and self.firebase_private_key)

    def safe_public_summary(self) -> dict[str, object]:
        """Return configuration metadata safe for diagnostics (zero secrets)."""
        return {
            "environment": self.voice_ai_env,
            "feature_enabled": self.voice_ai_feature_enabled,
            "outbound_calling_enabled": self.voice_ai_outbound_calling_enabled,
            "dev_auth_enabled": self.voice_ai_dev_auth_enabled,
            "firebase_project_id": self.firebase_project_id,
            "firebase_credentials_configured": self.firebase_credentials_configured,
            "allowed_origins": self.allowed_origins_list,
            "providers": {
                "stt": self.voice_ai_stt_provider,
                "tts": self.voice_ai_tts_provider,
                "llm": self.voice_ai_llm_provider,
                "vad": self.voice_ai_vad_provider,
                "telephony": self.voice_ai_telephony_provider,
            },
            "limits": {
                "max_concurrent_sessions": self.voice_ai_max_concurrent_sessions,
                "max_concurrent_sessions_per_institute": (
                    self.voice_ai_max_concurrent_sessions_per_institute
                ),
                "session_max_duration_seconds": self.voice_ai_session_max_duration_seconds,
                "session_idle_timeout_seconds": self.voice_ai_session_idle_timeout_seconds,
                "rate_limit_requests": self.voice_ai_rate_limit_requests,
                "rate_limit_window_seconds": self.voice_ai_rate_limit_window_seconds,
            },
        }


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    return Settings()
