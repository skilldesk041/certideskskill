# CertiDesk Voice AI — Production Readiness & Deployment Checklist

- **Current Status:** `PARTIALLY VERIFIED` (Sandbox & Dev Ready Only)
- **Outbound Calling:** `DISABLED` (`VOICE_AI_OUTBOUND_CALLING_ENABLED=false`)
- **Live Payments:** `DISABLED` (test-mode & proposal-only)

## Pre-Deployment Checklist

- [ ] Complete Phase 11 (Multi-Tenant Billing) if required for launch.
- [ ] Run full `next build` and Playwright browser smoke tests in CI.
- [ ] Run Firebase Emulator Suite security rules tests.
- [ ] Configure secrets via Secret Manager / host env (never `.env` in Git).
- [ ] Host Python FastAPI service on persistent WebSocket-capable compute (not stateless short-timeout serverless).
- [ ] Deploy Firestore composite indexes for `voiceAiActionProposals` (`(instituteId, reviewStatus)`, `(instituteId, idempotencyKey)`).
- [ ] Complete legal, privacy, telecom, and Voice DLT compliance sign-off before enabling outbound calling.
- [ ] Keep global Emergency Stop toggle verified and accessible to Super Admin.

## Rollback Procedure

1. Activate Global Emergency Stop (`POST /api/v1/automation/emergency-stop?active=true`).
2. Disable `ai_voice_automation` feature flag in Firestore `featureFlags`.
3. Revert deployment to last known good commit on `develop` (`1cb2783`).
4. Verify existing CertiDesk fee/student/follow-up ledgers are unaffected (all Phase 6–10 AI proposals never mutate core fee balances without human approval).
