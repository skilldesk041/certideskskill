# AI Voice Automation — Implementation Progress Tracker

## Git Strategy

- **Base branch:** `develop` (`1cb2783` — 5 commits ahead of `origin/main`, 0 behind)
- **Feature branch:** `feature/ai-voice-automation`
- **Remote push:** Deferred (requires authorization)

## Phase Log

### Phase 01 — Modular AI Voice Automation Foundation

- **Status:** Complete (awaiting user approval before Phase 02)
- **Commit:** `feat(voice-ai): establish modular AI voice automation foundation`
- **Completed Requirements:**
  - Dedicated branch `feature/ai-voice-automation` created without modifying `main` or `develop`.
  - Modular Python 3.12 FastAPI service scaffolded in `voice-ai/`.
  - Typed Protocols for STT, TTS, LLM, VAD, Telephony, ConversationMemory, SessionRepository, UsageMeter, AuditLogger, CallingSafetyPolicy.
  - Explicit unavailable adapters (no fake provider success; outbound calling disabled by default).
  - Endpoints implemented: `GET /health`, `GET /ready`, `GET /api/v1/capabilities`, `POST /api/v1/sessions`, `GET /api/v1/sessions/{sessionId}`, `DELETE /api/v1/sessions/{sessionId}`, `WS /api/v1/voice/stream`.
  - Validated 9-state session lifecycle engine with idempotency, concurrency caps, expiration cleanup, and ownership checks.
  - Firebase ID token verification + dev-only signed token guard (blocked in production) + RBAC + tenant isolation + rate limiting + structured redacting JSON logs.
  - Restricted Super Admin dev console at `/su/voice-ai` reusing existing CertiDesk UI components and theme (no sidebar redesign).
  - Default-off feature flag (`ai_voice_automation`) implemented in `src/services/voice-ai.service.ts`.
  - Documentation and automated tests added for both Python and TypeScript.
- **Verification Evidence:**
  - `pytest -v`: 21 passed, 0 failed (0.54s).
  - `mypy app`: Success, no issues found in 52 source files.
  - `ruff check app tests`: 0 issues across all Phase 1 foundation files. (4 pre-existing/external style warnings observed in `app/engines/llm/gemini.py`, `app/services/conversation/entities.py`, and `app/services/conversation/state_machine.py`, which were left untouched and excluded from the Phase 1 commit.)
  - `npm run type-check` (`tsc --noEmit`): exit 0 (0 errors).
  - `npm test` (`vitest run`): `tests/voice-ai.test.ts` passed; 245 passed / 7 pre-existing failures in unrelated test files (`certificate-studio-pdf`, `enterprise-academic-exam-studio`, `institute-portal`, `print-psd`, `royal-academic-certificate`, `security-scenarios`).
- **Known Blockers:** None for Phase 01 foundation. Live Firebase Auth verification on the Python service requires supplying `FIREBASE_CLIENT_EMAIL` and `FIREBASE_PRIVATE_KEY` in `voice-ai/.env` (never committed).

### Phase 02 — Advanced Multilingual Speech-to-Text Engine

- **Status:** Complete (awaiting user approval before Phase 03)
- **Commit:** `feat(voice-ai): implement multilingual speech recognition engine`
- **Hardware & Runtime Profile (measured):**
  - CPU: Intel Core i5-6300U @ 2.40GHz (2 cores / 4 logical threads), `x86_64`, no NVIDIA GPU / no CUDA.
  - RAM: 8083 MB total (~399–681 MB free under dev load).
  - Disk D: 35.58 GB free. Python 3.12.16.
  - Recommended local STT configuration: `faster-whisper` `tiny` model with `int8` CPU inference, `local_files_only=true`, idle unloading enabled.
- **Completed Requirements:**
  - Hardware capability detector (`app/engines/stt/hardware.py`).
  - Zero-dependency audio pipeline (`app/engines/stt/audio.py`): PCM16 & WAV validation, mono downmix, linear resampling (8 kHz telephony ↔ 16 kHz internal ↔ 48 kHz), DC-offset removal, normalization, clipping detection, WebM/Opus explicit decoder-unavailable error.
  - Lightweight CPU VAD (`app/engines/vad/energy.py`): `EnergyVADProvider` + `UtteranceSegmenter` with pre-roll buffering, min speech duration, silence timeout, max utterance cap.
  - Hindi, English & Hinglish vocabulary hints (`app/engines/stt/vocabulary.py`): preserves `raw_text` separate from Unicode-NFC `normalized_text`, explicit `financial_verification_required: true`.
  - Modular STT providers: `FasterWhisperSTTProvider` (optional `.[stt]` extra, lazy load, idle unload, timeout, semaphore concurrency cap) and `OpenAIWhisperAPIProvider` (strictly opt-in via `VOICE_AI_STT_ALLOW_PAID_API=true`, never auto-fallback).
  - REST endpoints: `GET /api/v1/stt/providers`, `GET /api/v1/stt/capabilities`, `POST /api/v1/stt/transcribe`, `GET /api/v1/stt/health`, `GET /api/v1/stt/metrics`.
  - WebSocket dotted streaming events: `audio.start`, `audio.chunk` (with `seq` out-of-order/duplicate rejection), `audio.end`, `speech.started`, `speech.ended`, `transcription.final`, `transcription.error`, `session.metrics`, `session.completed`.
  - Voice Studio Playground integrated inside `/su/voice-ai` (`VoiceStudioPlayground`): real Web Audio API microphone capture, device selector, pause/resume/stop, live `<canvas>` waveform, input volume meter, WAV/PCM upload, language/provider selectors, copy/clear/download, real latency/RTF/cost diagnostics.
- **Measured Audio Pipeline & VAD Benchmark (CPU):**
  - `short_2s_16k` (2.0s @ 16kHz): pipeline `259.65 ms`, VAD `17.16 ms`, total `276.81 ms`, **RTF `0.13841`**
  - `long_10s_8k` (10.0s @ 8kHz → 16kHz): pipeline `1117.59 ms`, VAD `159.47 ms`, total `1277.07 ms`, **RTF `0.12771`**
  - *Note:* `faster-whisper` package is optional (`uv pip install -e ".[stt]"`) and was not auto-downloaded into the low-RAM environment; real Whisper model RTF is not fabricated.
- **Known Limitations:**
  - `faster-whisper` model download requires installing `.[stt]` and ensuring ~1 GB+ free RAM for `tiny` (`int8`) inference.
  - WebM/Opus container decoding requires an external decoder (`ffmpeg`/`av`); WAV and PCM16 are supported natively.

### Phase 04 — Advanced Multilingual Text-to-Speech & Real-Time Voice Engine

- **Status:** Complete (awaiting user approval before Phase 05)
- **Commit:** `feat(voice-ai): implement multilingual streaming voice synthesis engine`
- **Completed Requirements:**
  - Extended `TTSProvider` & `StreamingTTSProvider` typed contracts (`app/engines/tts/base.py`).
  - Deterministic multilingual text normalizer (`app/engines/tts/normalizer.py`) supporting English, Hindi (Devanagari), and Hinglish (Roman Hindi) currency (`₹`, `Rs.`, `INR`), ISO/DMY dates, abbreviations (`ADCA`, `CCC`, `DCA`, `O Level`, `NIELIT`, `UPI`, `AI`), and sentence splitting while preserving exact `raw_text` & financial values.
  - Tenant-isolated pronunciation dictionary (`app/engines/tts/pronunciation.py`) blocking numeric/financial mutations (`FINANCIAL_MUTATION_BLOCKED`).
  - Controlled LRU+TTL static-phrase audio cache (`app/engines/tts/cache.py`) explicitly blocking sensitive/personalized/numeric text from shared caching (`rejected_sensitive` metric).
  - Echo-aware barge-in interruption controller (`app/engines/tts/barge_in.py`) with minimum speech duration and echo cooldown suppression.
  - Modular TTS provider adapters (`app/engines/tts/providers.py`): `PiperLocalTTSProvider` (CPU local), `SarvamTTSProvider`, `OpenAITTSProvider`, `ElevenLabsTTSProvider`, `AzureSpeechTTSProvider` — all opt-in, zero silent paid fallbacks, zero fake audio.
  - REST endpoints (`app/api/tts.py`): `GET /api/v1/tts/providers`, `GET /api/v1/tts/voices`, `GET /api/v1/tts/capabilities`, `GET /api/v1/tts/health`, `POST /api/v1/tts/synthesize`, `POST /api/v1/tts/preview`, `POST /api/v1/tts/cancel`, `GET /api/v1/tts/metrics`.
  - WebSocket dotted events added to `app/models/ws.py`: `synthesis.started`, `synthesis.chunk`, `synthesis.completed`, `synthesis.cancelled`, `synthesis.error`, `playback.started`, `playback.completed`, `playback.interrupted`, `playback.stopped`, `voice.metrics`.
  - Real **Voice Designer** tab integrated into `VoiceStudioDashboard` (`src/features/voice-ai/components/voice-designer.tsx`) backed by Super Admin Next.js BFF routes (`src/app/api/su/voice-ai/tts/{voices,synthesize}/route.ts`).
- **Measured Benchmarks (CPU):**
  - Normalization latency: `en` `1.361 ms`, `hi` `0.259 ms`, `hinglish` `0.177 ms`.
  - Static-phrase cache lookup avg: `9.01 µs`.
  - Barge-in cancel token signaling latency: `0.006 ms`.
  - *Note:* No local Piper binary or paid TTS API key is configured on this host; live synthesis RTF is not fabricated.
- **Known Limitations:**
  - Live local synthesis requires installing Piper + a compatible `.onnx` voice model (`VOICE_AI_PIPER_MODEL_PATH`).
  - Cloud TTS providers (`sarvam`, `openai_tts`, `elevenlabs`, `azure_speech`) require `VOICE_AI_TTS_ALLOW_PAID_API=true` and corresponding API keys.

### Phase 07 — Advanced Telephony Gateway & Real-Time Call Infrastructure

- **Status:** Complete (Sandbox only — awaiting user approval before Phase 08)
- **Commit:** `feat(voice-ai): implement secure modular telephony gateway`
- **Completed Requirements:**
  - Validated 16-state call lifecycle machine (`app/telephony/models.py`): `CREATED`, `VALIDATING`, `BLOCKED`, `QUEUED`, `CONNECTING`, `RINGING`, `ANSWERED`, `ACTIVE`, `ON_HOLD`, `COMPLETING`, `COMPLETED`, `BUSY`, `NO_ANSWER`, `REJECTED`, `FAILED`, `CANCELLED`.
  - Fail-closed `PreCallAuthorizationGateway` (`app/telephony/auth_gateway.py`) enforcing all 18 authorization, consent, suppression, calling hours, fee status, dispute, budget, and kill-switch checks.
  - Pure-Python bidirectional telephony codecs (`app/telephony/audio_transport.py`): G.711 μ-law/A-law encode/decode, 8 kHz ↔ 16 kHz resampling, bounded sequence-ordered `JitterBuffer`.
  - HMAC-SHA256 webhook security verifier (`app/telephony/webhooks.py`): signature verification, timestamp replay window, bounded deduplication cache.
  - Provider adapters (`app/telephony/providers.py`): complete local `SandboxTelephonyProvider` + honest capability specs for `Exotel`, `Knowlarity`, and `Twilio` (all external providers refuse real calls until credentials & compliance are verified).
  - Centralized `TelephonyGateway` (`app/telephony/gateway.py`): server-side global/institute/provider kill switches, idempotent call creation, masked contact history, tenant isolation, emergency stop cancellation.
  - REST API endpoints (`app/api/telephony.py`): `providers`, `capabilities`, `health`, `sandbox/test`, `eligibility/preview`, `sandbox/calls`, `calls`, `calls/{call_id}`, `metrics`, `usage`, `compliance`, `emergency-stop`, `webhooks/{provider}`.
  - Frontend Telephony Gateway panel (`src/features/voice-ai/components/telephony-gateway-panel.tsx`) + Super Admin BFF proxies (`src/app/api/su/voice-ai/telephony/{overview,emergency-stop}/route.ts`).
- **Measured Benchmarks (20ms frame, local CPU):**
  - G.711 μ-law roundtrip: `283.39 µs`
  - G.711 A-law roundtrip: `213.57 µs`
  - 8 kHz → 16 kHz → 8 kHz resampling roundtrip: `647.59 µs`
  - HMAC-SHA256 webhook verify + replay + dedup: `11.11 µs`
- **Known Blockers for Production Calling:**
  - TRAI / Voice DLT compliance verification, provider KYC onboarding, verified caller CLI, and explicit production credentials are required before enabling real outbound calling.

### Phase 09 — Smart Payment, Reconciliation & Follow-Up Automation

- **Status:** Complete (Sandbox / test-mode only — awaiting user approval before Phase 10)
- **Commit:** `feat(voice-ai): implement secure payment reconciliation and follow-up automation`
- **Existing Financial Audit Findings:**
  - Authoritative CertiDesk ledger uses integer paise (`100 paise = ₹1`) in `student_fee_plans` and `fee_payments` (`src/services/fee.service.ts`), follow-ups & promises in `feeFollowUps`, `feePaymentPromises`, `feePromiseAllocations` (`src/services/fee-followup.service.ts`), and raw-body HMAC-SHA256 verification (`src/lib/security/razorpay.ts`).
- **Completed Requirements:**
  - Validated 16-state payment lifecycle (`app/payments/models.py`) using integer paise (zero float errors).
  - Modular providers (`app/payments/providers.py`): `SandboxPaymentProvider` + honest `RazorpayTestProvider` (requires `rzp_test_*` keys; never live payments).
  - Atomic `PaymentReconciliationEngine` (`app/payments/engine.py`): request validation (no overpayment, INR only, idempotency), raw-body HMAC-SHA256 webhook verification, replay/duplicate suppression, reconciliation exception creation (`amount_mismatch`, `currency_mismatch`, `unmatched_provider_payment`), unique receipt issuance, explicit promise fulfillment (full/partial), follow-up sync events, and automatic reminder job cancellation when balance clears.
  - REST endpoints (`app/api/payments.py`): `providers`, `summary`, `requests`, `approve`, `link`, `cancel`, `receipts`, `webhooks/{provider}`.
  - Frontend Payment Management panel (`src/features/voice-ai/components/payment-management-panel.tsx`) + Super Admin BFF route (`src/app/api/su/voice-ai/payments/overview/route.ts`).
- **Known Blockers for Live Payments:**
  - Production Razorpay credentials, authorized merchant onboarding, and explicit adult admin approval are required before enabling live payments.

### Phase 10 — Advanced AI Admin Dashboard, Analytics & Centralized Control Centre

- **Status:** Complete (awaiting user approval before Phase 11)
- **Commit:** `feat(voice-ai): implement advanced admin dashboard analytics and control centre`
- **Completed Requirements:**
  - Control Centre domain package (`app/control_centre/models.py`, `app/control_centre/service.py`): deduplicated incidents (`open` / `acknowledged` / `investigating` / `resolved`), immutable redacted audit entries, and CSV export with formula-injection neutralization (`sanitize_csv_cell`).
  - REST API endpoints (`app/api/control_centre.py`): `overview`, `health`, `incidents`, `incidents/{id}/status`, `audit-logs`, `reports/export`.
  - Unified frontend `ControlCentrePanel` (`src/features/voice-ai/components/control-centre-panel.tsx`) integrating Overview KPIs, date range filter, `TelephonyGatewayPanel`, `PaymentManagementPanel`, Incident Management Centre, and Audit Logs, backed by `src/app/api/su/voice-ai/control-centre/overview/route.ts`.
  - Zero fabricated Firebase quota/billing numbers (explicitly reported as `unavailable`).
- **Known Limitations:**
  - Persistent cross-restart incident/audit storage and Phase 11 load testing remain scheduled for subsequent phases.

### Phase 11 — Multi-Tenant AI Billing, Subscriptions, Usage Metering & Cost Optimization

- **Status:** Complete (Sandbox only — awaiting user approval before Phase 12)
- **Commit:** `feat(voice-ai): implement multi-tenant billing and usage optimization`
- **Existing Subscription Audit Findings:**
  - Existing CertiDesk billing (`src/services/billing.service.ts`) uses integer paise with `taxRateBps` basis points (`computeInvoiceTotals`), immutable `planVersions`, `pricingRules`, `billingInvoices`, `creditNotes`, and `FEATURE_REGISTRY`. Existing ₹0/₹499/₹999 plans preserved untouched.
- **Completed Requirements:**
  - Billing domain models (`app/billing/models.py`): `BillingLifecycleState`, `AIBillingAccount`, immutable `PricingVersion`, append-only `CreditLedgerEntry`, `CreditReservation`, `BillingInvoice` (`is_sandbox: true`).
  - Atomic `MultiTenantBillingEngine` (`app/billing/engine.py`): strict tenant isolation, concurrent reservation double-spend prevention, partial settlement & unused credit release, daily/monthly budget hard caps, immutable published pricing versions, integer-paise tax calculation (`tax_rate_bps=0` default; no invented GST rates), and profitability separation of prepaid credits vs settled usage.
  - REST API (`app/api/billing.py`): `accounts`, `account/{institute_id}`, `reservations`, `settle`, `release`, `ledger`, `pricing`, `invoices`, `profitability`.
  - Frontend `BillingUsagePanel` (`src/features/voice-ai/components/billing-usage-panel.tsx`) + Super Admin BFF route (`src/app/api/su/voice-ai/billing/overview/route.ts`).
- **Known Blockers for Live Billing:**
  - Commercial AI add-on pricing, verified GST/tax rates, and authorized billing approval are required before charging real customers.

### Phase 03 — Advanced AI Conversation & Intelligence Engine

- **Status:** Complete (awaiting user approval before Phase 04)
- **Commit:** `feat(voice-ai): implement multilingual conversation intelligence engine`
- **Architecture & Completed Components:**
  - **Modular LLM Provider Layer (`app/engines/llm/`):** Verified official REST adapters for Google Gemini (`gemini.py`), OpenAI & OpenAI-compatible endpoints (`openai_compat.py`), and local Ollama (`ollama.py`), plus `pricing.py` (indicative USD cost estimation clearly labeled as estimate) and `registry.py` (zero silent fallback to paid providers, no auto-downloading local models).
  - **Intent Recognition (`app/services/conversation/intents.py`):** Deterministic multilingual classifier covering all 17 intents across English, Hindi (Devanagari), and Hinglish with multi-intent support and no fabricated confidence scores.
  - **Entity Extraction (`app/services/conversation/entities.py`):** Deterministic extraction and `Asia/Kolkata` timezone-aware normalization for INR amounts, calendar/relative dates, callback times, payment methods, language, payment promises, and dispute reasons. Preserves raw text; never treats claims as verified payment evidence.
  - **Memory Management (`app/services/conversation/memory.py`):** Tenant-isolated, session-scoped memory (`(institute_id, session_id)` enforced) with bounded context window and rolling summarization of older turns (`training_opt_out=True`).
  - **Conversation State Machine (`app/services/conversation/state_machine.py`):** Enforces all 13 validated states (`INITIALIZED` through `CANCELLED`), blocks `FEE_DISCUSSION` before recipient verification, and makes `OPTED_OUT` terminal.
  - **Secure Tool Registry (`app/services/conversation/tools.py`):** Allowlisted, schema-validated framework for 10 tools executing strictly against isolated synthetic fixtures (`execution_mode: "simulated"`), with tenant checks, verification checks, timeouts, idempotency, and audit records.
  - **Policies & Prompt Injection Guard (`app/services/conversation/policies.py`, `security_guard.py`):** Versioned prompts (`v1.0.0`) separating immutable mandatory safety rules from editable institute settings. Deterministic guard blocks prompt extraction, secret exfiltration, unauthorized tool requests, cross-tenant lookups, verification bypass, and role escalation.
  - **Response Pipeline & Cost Engine (`app/services/conversation/response_pipeline.py`, `cost_engine.py`):** Sentence boundary detection ready for Phase 4 TTS, length/privacy/financial-fact validation with safe fallback, deterministic fast-path for greetings/opt-outs/wrong-number/endings, session & institute daily budget hard stops.
  - **Orchestrator & Endpoints (`app/services/conversation/orchestrator.py`, `app/api/llm.py`, `app/api/conversations.py`, `app/api/ws.py`):**
    - `GET /api/v1/llm/providers`, `/capabilities`, `/health`
    - `POST /api/v1/conversations`, `GET /api/v1/conversations/{id}`, `POST /api/v1/conversations/{id}/messages` (JSON + SSE stream), `POST /api/v1/conversations/{id}/cancel`, `GET /api/v1/conversations/{id}/summary`
    - Extended WebSocket events preserving Phase 1 and Phase 2 compatibility (`conversation.started`, `intent.detected`, `entity.extracted`, `response.started`, `response.delta`, `response.validated`, `response.completed`, `tool.requested`, `tool.completed`, `tool.rejected`, `conversation.escalated`, `conversation.completed`, `conversation.error`, `usage.updated`).
  - **Frontend Studio (`src/features/voice-ai/components/`):** Tabbed Voice AI Studio adding the **Conversation Playground** with text + browser mic input, streaming/turn diagnostics, agent config, transcript export, and synthetic-only banner.
- **Verification Evidence:**
  - Automated tests use deterministic test doubles (`FakeStreamingLLM`, `httpx.MockTransport`); no live external paid LLM calls were executed during CI.
  - Benchmarks (`scripts/benchmark_conversation.py`): deterministic fast-path p95 `6.59 ms` (avg `43.34 ms` incl. cold init), LLM-double avg `85.99 ms` / TTFT `23.73 ms`, `208.0` avg tokens/turn (~`$0.000029` est. on `gemini-2.0-flash`), 10 concurrent sessions in `53.32 ms`, peak traced memory `659.6 KB`.
- **Known Blockers:** Real LLM provider smoke tests require setting `GEMINI_API_KEY`, `OPENAI_API_KEY`, or running local Ollama with a pre-pulled model in `voice-ai/.env`. Production outbound calling remains disabled.

### Phase 05 — Complete Real-Time Voice Studio & Simulated Call Playground

- **Status:** Complete (awaiting user approval before Phase 06)
- **Commit:** `feat(voice-ai): integrate realtime voice studio and simulated call playground`
- **Completed Requirements:**
  - **Voice Studio Models & Store (`app/models/studio.py`, `app/services/studio/store.py`):**
    - Versioned **Agent Builder** profiles (`draft`/`test`/`approved`) with immutable `mandatory_safety_locked=True` and `outbound_calling_enabled=False`.
    - Typed declarative **Conversation Rules** with deterministic conflict detection (blocks disabling fee verification).
    - Tenant-scoped **Knowledge Base** separating `draft` vs `approved` synthetic entries.
    - Isolated **Simulated Call Engine** (`SIMULATED_IDLE` → `RINGING` → `CONNECTED` → `ON_HOLD` / `INTERRUPTED` / `ENDED` / `REJECTED` / `NO_ANSWER` / `BUSY` / `FAILED` / `NETWORK_INTERRUPTION`). Zero real phone calls; recording disabled by default.
    - **23 Built-in Test Scenarios** + custom scenario creation and deterministic evaluator invoking the real `ConversationOrchestrator` and call simulator.
    - Tenant-isolated **Session History** (with deletion & recording-disabled-by-default) and **Usage & Cost Summary** separating local vs paid requests with invoice disclaimer.
  - **REST APIs (`app/api/studio.py`) & Next.js Proxy (`src/app/api/su/voice-ai/studio/[...path]/route.ts`):**
    - `/api/v1/agents` (list, create, get, patch, test)
    - `/api/v1/conversation-rules` (list, create, validate)
    - `/api/v1/knowledge-base` (list, create)
    - `/api/v1/simulations` (create, get, action, end)
    - `/api/v1/test-scenarios` (list, create, run)
    - `/api/v1/session-history` (list, delete)
    - `/api/v1/usage/summary`
  - **Complete 10-Tab Voice Studio UI (`src/features/voice-ai/components/voice-studio-dashboard.tsx`):**
    - Overview, Test Call (real Web Audio API mic waveform & RMS meter + simulated call controls + searchable/copyable/exportable live transcript), Agent Builder, Voice Designer (honest Phase 4 TTS unavailable status + browser dev `speechSynthesis` preview), Conversation Rules, Knowledge Base, Test Scenarios, Session History, Diagnostics, Usage & Cost.
- **Verification Evidence:**
  - `pytest`: **76 passed**, 0 failed (including all **23/23 built-in test scenarios** passing against the real orchestrator & simulator).
  - `mypy app`: **Success: no issues found in 81 source files**.
  - `eslint`: **0 errors, 0 warnings** across all Phase 5 files.
  - `tsc --noEmit`: **0 errors in `src/`** (only stale auto-generated `.next/types/validator.ts` cache reported outside source).
- **Known Limitations / Blockers:**
  - **Phase 04 (Backend TTS)** has not yet been implemented in the repository; the Voice Studio honestly displays backend TTS as unavailable and provides optional browser-native `speechSynthesis` for local dev testing only.
  - Real microphone & real LLM/STT inference tests require local browser mic permission and configured API keys / local models in `voice-ai/.env`. Production outbound calling remains strictly disabled.

### Phase 06 — Secure CertiDesk Database & Fee Management Integration

- **Status:** Complete (awaiting user approval before Phase 07)
- **Commit:** `feat(voice-ai): integrate secure student fee and follow-up services`
- **Existing Architecture Audit Findings:**
  - Authoritative collections reused directly: `institutes`, `users`, `students`, `courses`, `batches`, `student_fee_plans`, `fee_payments`, `feeReceipts`, `feeRefunds`, `feeStructures`, `feeFollowUps`, `feePaymentPromises`, `feePromiseAllocations`, `feeReminderRules`, `feeReminderDeliveries`, `audit_logs`, `featureFlags`, `institute_settings`.
  - Reused authoritative fee breakdown logic: `computeMonthlyDueBreakdown()` in `src/lib/finance/monthly-dues.ts` (integer paise — no parallel AI fee calculation created).
  - Existing student statuses respected: `active`, `on_leave`, `dropped`, `completed`, `suspended`, `inactive`, `cancelled`, `disabled`, `deleted`.
- **Completed Components:**
  - **Integration Service (`src/services/voice-ai-integration.service.ts`):**
    - Minimal PII projection (`buildMinimalStudentContext` strips `idProofNumber`, `email`, `phone`, `uid`, `photoDataUrl`).
    - Authoritative integer-paise fee summary (`computeAuthoritativeFeeSummary` wrapping `computeMonthlyDueBreakdown`, including discounts, payments, refunds, overdue/due/upcoming installments, latest payment status).
    - Deterministic communication eligibility evaluator (`evaluateCommunicationEligibility`) checking opt-out, wrong-number, disputes, payment verification pending, excluded student statuses (`dropped`/`completed`/`cancelled`/`disabled`/`deleted`/`inactive`/`suspended`), fee frozen/paused, consent status, and verified adult contact.
    - Bounded 30s tenant-scoped cache with explicit invalidation (`invalidateVoiceAiCache`) and read/write counter instrumentation (`getIntegrationDbMetrics`).
    - Transactional action proposal review (`reviewVoiceAiActionProposal`): approving a proposal creates a follow-up entry in `feeFollowUps` with `source: "ai_voice_proposal"` and NEVER mutates fee balances or creates payment transactions.
  - **New Tenant-Scoped AI Collections (no duplication of core records):**
    - `voiceAiConsentRecords` (key: `${instituteId}_${studentId}`)
    - `voiceAiActionProposals` (query indexes: `(instituteId, reviewStatus)`, `(instituteId, idempotencyKey)`)
  - **Authenticated Next.js Integration APIs (`src/app/api/su/voice-ai/integration/`):**
    - `GET /students/[studentId]`
    - `GET /defaulters` (paginated, category-filtered read-only preview)
    - `GET/POST /consent/[studentId]` (immediate opt-out enforcement)
    - `GET/POST /actions` (idempotent proposal queue)
    - `POST /actions/[proposalId]/review` (transactional approve/reject)
  - **Python Secure Integration Gateway (`voice-ai/app/services/integration/gateway.py`):**
    - All 14 Phase 6 tools cataloged (`getStudentContext`, `getVerifiedFeeStatus`, `getOutstandingInstallments`, `getLatestPaymentStatus`, `getInstituteInformation`, `getRecipientAuthorization`, `getCommunicationConsent`, `getExistingFollowUp`, `getExistingPaymentPromise`, `proposePaymentPromise`, `proposeCallback`, `proposeFeeDispute`, `proposeHumanEscalation`, `requestOptOut`), separating read-only vs proposal-only vs deterministic opt-out.
    - Explicit `synthetic_sandbox` vs `authorized_integration` modes; zero silent fallback on gateway failure.
  - **UI Component (`src/features/voice-ai/components/action-review-queue.tsx`):** Reusable AI Action Review Queue for approving/rejecting proposed actions with zero automatic fee mutation.
- **Verification Evidence:**
  - Python `pytest`: **80 passed**, 0 failed.
  - Python `mypy app`: **Success: no issues found in 91 source files**.
  - Vitest `tests/voice-ai-phase6.test.ts`: **4 passed**, 0 failed.
  - `eslint` (Phase 6 files): **0 errors, 0 warnings**.
- **Known Blockers:** Live Firebase Emulator / staging integration tests require running the Firestore emulator with service account credentials. Real outbound calling and production fee mutations remain strictly disabled.

### Phase 08 — Intelligent AI Fee Collection Automation (Sandbox Mode)

- **Status:** Complete (awaiting user approval before Phase 09)
- **Commit:** `feat(voice-ai): implement consent-based fee reminder automation`
- **Completed Requirements:**
  - **Automation Models (`app/models/automation.py`):** 10-state `CampaignState` machine with strict transition validation, 11-state `JobState` lifecycle, 9-state `PromiseState` tracking, `execution_mode="sandbox"`, `outbound_calling_enabled=False`.
  - **Centralized Fail-Closed Suppression Engine (`app/services/automation/suppression.py`):** Enforces all 14 checks (emergency stop, institute disabled, unverifiable record fail-closed, opt-out, wrong number, missing consent, missing recipient authorization, minor protection, already paid, fee dispute, pending payment verification, existing payment promise, active conversation, pending human escalation, frequency limit, restricted hours, duplicate reminder).
  - **Fee Automation Engine (`app/services/automation/engine.py`):**
    - Automation rules CRUD + duplicate/window conflict validator (`mandatory_consent_locked=True`, `requires_human_approval=True`).
    - Campaign manager (`submit`, `approve`, `schedule`, `run_sandbox`, `pause`, `resume`, `cancel`, `archive`) with eligibility preview, budget guardrails, idempotent job creation, and just-in-time revalidation before every job execution.
    - Real-time payment revalidation (`revalidate_payment`): recalculates overdue/remaining balances, handles partial/full payments and refunds (refunds never auto-reenable contact), updates payment promises (`partially_fulfilled`/`fulfilled`), and automatically cancels obsolete pending reminder jobs.
    - Deterministic conversation outcome processor (opt-out, wrong-number, payment claim, dispute, financial difficulty, installment, payment promise) + deduplicated internal staff notifications + global emergency stop.
  - **REST APIs (`app/api/automation.py`) & Next.js Proxy (`src/app/api/su/voice-ai/automation/[...path]/route.ts`):**
    - `/overview`, `/emergency-stop`, `/rules`, `/rules/validate`, `/campaigns`, `/campaigns/{id}/preview`, `/campaigns/{id}/action`, `/jobs`, `/payments/revalidate`, `/promises`, `/outcomes/process`, `/notifications`.
  - **UI Component (`src/features/voice-ai/components/automation-dashboard.tsx`):** Verified sandbox overview metrics, global emergency stop toggle, and Campaign Manager with eligibility counts and budget enforcement.
- **Verification Evidence:**
  - Python `pytest`: **89 passed**, 0 failed (including full E2E sandbox workflow and all 14 suppression rules).
  - Python `mypy app`: **Success: no issues found in 101 source files**.
- **Known Blockers:** Production outbound dispatch, durable Cloud Tasks/scheduled worker deployment, and live Firestore persistence remain gated behind authorization. All execution stays in sandbox mode.

### Phase 12 — Complete Global Audit, Security Hardening & Production Readiness

- **Status:** Complete (`PARTIALLY VERIFIED` — see `KNOWN_BLOCKERS.md`)
- **Commit:** `feat(voice-ai): complete global audit and production readiness hardening`
- **Audit Results:**
  - Verified Phases 01–10 present on `feature/ai-voice-automation` (10 commits ahead of `develop`). Phase 11 (Multi-Tenant Billing) is not yet implemented on this branch and is documented honestly.
  - Repository inventory measured: **212** Next.js pages, **188** Next.js API routes, **15** Python API routers, **16** Python test files, **52** TS test files, **67** Firestore collection rule blocks (**0** permissive `if true` rules, **0** leaked secrets detected).
  - Fixed real `mypy` type error in `voice-ai/app/api/control_centre.py:222` (`build_safe_csv` row typing).
  - Documentation added: `GLOBAL_AUDIT_REPORT.md`, `SECURITY_AUDIT.md`, `KNOWN_BLOCKERS.md`, `PRODUCTION_READINESS.md`.
- **Quality Gates Executed:**
  - Python `pytest`: **93 passed**, 0 failed.
  - Python `mypy app`: **Success: no issues found in 109 source files**.
  - Vitest (`voice-ai.test.ts`, `voice-ai-phase6.test.ts`): **8 passed**, 0 failed.
  - ESLint (all Voice AI TS files): **0 errors, 0 warnings**.
- **Release Recommendation:** **PARTIALLY VERIFIED** — production outbound calling, live payments, and paid billing remain locked disabled.
