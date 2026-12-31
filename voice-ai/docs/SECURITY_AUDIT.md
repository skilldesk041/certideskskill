# CertiDesk Voice AI — Security Audit (Phase 12)

## Automated Static Checks Executed

1. **Secret Scan (`voice-ai/app/**/*.py`, `src/features/voice-ai/**/*`, `src/app/su/(portal)/voice-ai/page.tsx`):**
   - Pattern checked: Google API keys (`AIza...`), OpenAI keys (`sk-...`), `BEGIN PRIVATE KEY`.
   - Result: **0 leaked secrets found**.
2. **Firestore Security Rules (`firestore.rules`):**
   - Total collection rule blocks audited: **67**.
   - Permissive `allow read: if true` / `allow write: if true` rules: **0**.
   - Default deny fallback (`match /{document=**} { allow read, write: if false; }`) verified intact.
   - Server-only writes enforced on all sensitive financial, student, and AI collections.
3. **Authentication & Multi-Tenant Controls:**
   - Every Python endpoint validates Bearer token (`get_current_principal`) and rejects unauthenticated requests (`401`).
   - Cross-tenant access checks enforced server-side (`resolveAuthorizedInstitute` in Next.js; `principal.institute_id` checks in Python).
   - LLM never receives direct Firestore access or arbitrary SQL/shell execution rights.
4. **Mandatory Safety Invariants:**
   - `outbound_calling_enabled` defaults to `False` across all configs, agents, campaigns, and telephony adapters.
   - Fee disclosure blocked before recipient verification.
   - Opt-out and wrong-number suppressions fail closed and override configurable rules.
   - Prompt injection guard blocks system prompt extraction, secret exfiltration, SQL/shell requests, cross-tenant lookups, verification bypass, and role escalation.
