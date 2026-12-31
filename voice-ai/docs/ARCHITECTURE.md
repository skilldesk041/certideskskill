# Architecture & Phase Roadmap

## Overview

CertiDesk Voice AI operates as a decoupled Python FastAPI service (`voice-ai/`) integrated into the existing CertiDesk Next.js 16 + Firebase Auth + Firestore platform.

- **Single source of truth:** Reuses CertiDesk authentication claims (`role`, `instituteId`, `permissions`), Firestore feature flags (`ai_voice_automation`), audit conventions, and UI design system.
- **No duplicate databases or logins:** Zero separate user DB, student records, or fee ledgers.
- **Lazy provider registry:** `STTProvider`, `TTSProvider`, `LLMProvider`, `VADProvider`, and `TelephonyProvider` protocols decouple core lifecycle code from SDKs. Unconfigured adapters return explicit `PROVIDER_UNAVAILABLE` states and never fake success.

## Component Layout

```text
voice-ai/
├── app/
│   ├── main.py              # FastAPI app factory, CORS, lifespan, error handlers
│   ├── core/                # config, logging, rate_limit, security, exceptions
│   ├── api/                 # health, capabilities, sessions, ws
│   ├── engines/             # stt, tts, llm, vad typed Protocols
│   ├── providers/           # registry, unavailable stubs, disabled telephony
│   ├── services/            # session_manager, safety, memory, metering, audit
│   ├── repositories/        # session_store Protocol + in-memory impl
│   ├── models/              # api, auth, session, safety, ws Pydantic models
│   └── utils/               # sensitive-data redaction
├── tests/
├── scripts/
└── docs/
```

## Frontend Integration

- `src/services/voice-ai.service.ts` — server-only proxy and default-off feature flag evaluator.
- `src/app/api/su/voice-ai/*` — Super Admin API routes for status, session creation, and cancellation.
- `src/app/su/(portal)/voice-ai/page.tsx` — restricted diagnostic dev console (does not modify sidebar navigation).

## 12-Phase Roadmap

1. **Phase 01 (Current):** Modular foundation, FastAPI service, auth/tenant isolation, session state machine, safety interfaces, dev console, tests.
2. **Phase 02:** Firestore session/audit/safety persistence adapters & institute configuration UI.
3. **Phase 03:** VAD + audio framing pipeline & WebSocket backpressure tuning.
4. **Phase 04:** STT provider adapter (configurable self-hosted/API).
5. **Phase 05:** TTS provider adapter & streaming playback.
6. **Phase 06:** LLM conversation engine with fee-reminder guardrails (no threats/shaming).
7. **Phase 07:** Student/fee/defaulter read-only context bridge (reusing CertiDesk services).
8. **Phase 08:** Consent, opt-out, suppression list, and permitted hours management UI.
9. **Phase 09:** Sandbox telephony integration & call recording disclosure flow.
10. **Phase 10:** Human escalation workflow & follow-up log sync.
11. **Phase 11:** Cost/usage metering, quotas, load & chaos testing.
12. **Phase 12:** Compliance sign-off, production deployment prerequisites, gradual rollout.

## Deployment Prerequisites

- Verified Firebase Admin SDK service account credentials in secret manager.
- `VOICE_AI_ENV=production` and `VOICE_AI_DEV_AUTH_ENABLED=false`.
- Strict `VOICE_AI_ALLOWED_ORIGINS` (no wildcards).
- Signed compliance approval before setting `VOICE_AI_OUTBOUND_CALLING_ENABLED=true`.
