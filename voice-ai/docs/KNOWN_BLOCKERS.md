# CertiDesk Voice AI — Known Blockers & Release Status

## Release Recommendation: `PARTIALLY VERIFIED`

Production outbound calling, live payment collection, and paid multi-tenant billing **must remain disabled** until the items below are resolved and explicitly approved.

| Blocker | Category | Impact | Resolution |
| --- | --- | --- | --- |
| Phase 11 Multi-Tenant Billing not implemented | Feature Scope | Credit reservations, add-on billing, invoice settlement unavailable | Implement Phase 11 when approved |
| Live LLM/STT/TTS credentials not configured in CI | External Config | Automated tests use deterministic doubles / `MockTransport` | Supply credentials in staging `.env` (never commit) |
| Live Firebase Emulator integration tests not run | Infrastructure | Firestore rules & transactions verified statically / unit-tested | Run against Firebase Emulator Suite in CI/staging |
| Legal / Indian telecom / Voice DLT compliance review | Compliance | Real outbound calling prohibited until verified | Complete onboarding, DLT/Voice DLT, consent & privacy review |
| `ruff` formatting backlog (129 lint items, mostly `E501`) | Code Quality | Style only; zero functional impact | Run targeted `ruff format` pass in maintenance PR |
| Full `next build` / Playwright E2E not executed in this turn | Verification | Production bundle build & real-browser smoke tests pending | Run in clean CI runner before release |
