# CertiDesk — Baseline Measurements, Audit Findings & Remediation Plan

**Stage:** 2 (Baseline), 3 (Audit), 4 (Remediation Plan)  
**Date:** 2026-12-15  
**Status:** Awaiting User Approval (Stage 5) before implementing code changes.

---

## 1. Baseline Measurements

| Check                  | Command              | Result               | Details                                                                                                             |
| :--------------------- | :------------------- | :------------------- | :------------------------------------------------------------------------------------------------------------------ |
| TypeScript             | `npm run type-check` | **PASS**             | `tsc --noEmit` exited with code 0 (71s)                                                                             |
| ESLint                 | `npm run lint`       | **PASS (1 warning)** | 0 errors, 1 warning (`react-hooks/exhaustive-deps` in `src/features/students/components/inquiries-client.tsx:84:6`) |
| Production Build       | `npm run build`      | **PASS**             | Next.js 16.4.6 Turbopack compiled in 113s, 330 pages generated; 2 Edge Runtime deprecation warnings                 |
| Unit/Integration Tests | `npm test`           | **FAIL (4/144)**     | 20/24 files passed (140/144 tests passed, 4 failed in 59.25s)                                                       |

---

## 2. Verified Findings (Prioritized P0–P3)

### P1 — High: Firestore 500-Operation Batch Limit in `updateCentralPricingConfig`

- **File:** `src/services/su-platform.service.ts` (`updateCentralPricingConfig`, lines 244–256)
- **Evidence:** `const instSnap = await institutesCollection().get();` followed by a single `db.batch()` loop over all `instSnap.docs` and `await syncBatch.commit()`.
- **Root Cause:** Firestore `WriteBatch` supports a maximum of 500 operations. If the platform has >500 institutes, updating central pricing will throw an error and leave institutes out of sync with `platform_config/pricing`.
- **Also causes:** `tests/super-admin-portal.test.ts` failure (`TypeError: institutesCollection(...).get is not a function` because the test mock did not stub `.get()`).
- **Proposed Solution:** Chunk institute updates into batches of 450 operations, and update the test mock in `tests/super-admin-portal.test.ts` to cover chunked batching.

### P1 — High: Failing Regression Tests (4/144)

1. **`tests/super-admin-portal.test.ts:277`** — `updates central pricing with history and audit trail` failed with `TypeError: institutesCollection(...).get is not a function`.
2. **`tests/certificate-studio-pdf.test.ts:133`** — `loads and validates all 5 professional presets from catalog without boundary errors` failed: expected `CERTIFICATE_PRESETS_CATALOG` length 5, received 6.
3. **`tests/enterprise-academic-exam-studio.test.ts:176`** — `resolves only approved placeholders and generates valid A4 vector PDFs` timed out at 25,000ms (Chromium PDF rendering in test environment).
4. **`tests/security-scenarios.test.ts:465`** — `13. Wallet cannot go negative` timed out at 5,000ms (26.6s elapsed, likely worker contention with Chromium PDF tests).

### P2 — Medium: Edge Runtime Deprecation Warnings in Next.js 16 Build

- **Evidence:** `npm run build` emitted: `The Edge Runtime is deprecated. You can use the "nodejs" runtime instead.` and `Using edge runtime on a page currently disables static generation for that page`.
- **Proposed Solution:** Locate routes/pages exporting `runtime = "edge"` and evaluate migrating to `nodejs` runtime where appropriate.

### P3 — Low: ESLint `react-hooks/exhaustive-deps` Warning

- **File:** `src/features/students/components/inquiries-client.tsx:84:6`
- **Evidence:** `React Hook React.useMemo has a missing dependency: 'showArchived'.`
- **Proposed Solution:** Include `showArchived` in the `useMemo` dependency array.

---

## 3. Recommended Next Steps (Stage 5 Approval)

With your approval, we will proceed to **Stage 6 (Implementation)** in small, isolated steps:

1. Fix `updateCentralPricingConfig` in `src/services/su-platform.service.ts` to chunk Firestore batch writes (≤450 ops/batch) and fix the `institutesCollection().get` mock in `tests/super-admin-portal.test.ts`.
2. Fix the 3 remaining test failures (`certificate-studio-pdf.test.ts`, `enterprise-academic-exam-studio.test.ts`, `security-scenarios.test.ts`) so `npm test` passes 100%.
3. Fix the ESLint warning in `src/features/students/components/inquiries-client.tsx`.
4. Continue deep-dive audits into Razorpay webhook idempotency, wallet transaction atomicity, and N+1 Firestore reads across `/api/institute/*` and `/api/su/*`.
