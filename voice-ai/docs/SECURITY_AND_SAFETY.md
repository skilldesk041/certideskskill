# Security & Calling Safety Model

## Security Controls

- **Firebase ID Token Verification:** Lazy Firebase Admin SDK verification with `check_revoked=True`.
- **Dev Token Guard:** HMAC-SHA256 signed `dev.<payload>.<sig>` tokens are strictly rejected when `VOICE_AI_ENV=production` or `VOICE_AI_DEV_AUTH_ENABLED=false`.
- **Multi-Tenant Isolation:** Non-Super-Admin callers cannot create, read, or cancel sessions belonging to another `institute_id`.
- **Session Ownership:** Within an institute, staff can only access sessions they created; `institute_admin` and `super_admin` have supervisory visibility.
- **Role Restrictions:** `student` role is explicitly forbidden from Voice AI endpoints.
- **Strict CORS:** Configured via `VOICE_AI_ALLOWED_ORIGINS`; wildcards are stripped in production.
- **Rate Limiting:** Sliding-window per-user/per-IP limiter returning HTTP `429` with `Retry-After`.
- **Sensitive-Data Redaction:** Automatic redaction of bearer tokens, emails, phone numbers, and secret keys in structured JSON logs and audit records.
- **Feature Flag Default-Off:** Missing Firestore `featureFlags/ai_voice_automation` document always evaluates to `false`.

## Calling Safety & Privacy Policy Interfaces

Implemented in `app/models/safety.py` and `app/services/safety.py`:

- Authorized adult fee payer verification
- Explicit recipient consent status (`granted`, `denied`, `revoked`, `unknown`)
- Opt-out & suppression list blocking
- Permitted local calling window (`Asia/Kolkata`, configurable)
- Maximum retry cap enforcement
- Payment-already-received suppression check
- Recording disclosure requirement
- Human escalation triggers (minor answered, dispute, complaint, requested human)

**Outbound calling remains disabled by default** until an authorized administrator completes telecom compliance verification, provider onboarding, and recipient consent checks.

## Environment Variables

See [../.env.example](../.env.example). Backend secrets are never exposed to the Next.js client bundle.
