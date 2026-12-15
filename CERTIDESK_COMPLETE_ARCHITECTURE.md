# CertiDesk — Complete Architecture Map (Stage 1 Discovery)

**Generated:** 2026-12-15  
**Repository:** `d:\Coding\Certidesk 2.0`  
**Production URL:** `https://certidesk.sbci.online`

---

## 1. Technology Stack & Framework Versions

| Layer                | Technology                                            | Version                            |
| :------------------- | :---------------------------------------------------- | :--------------------------------- |
| Framework            | Next.js (App Router, Turbopack)                       | `^16.0.0` (16.4.6 installed)       |
| UI Library           | React / React DOM                                     | `^19.0.0`                          |
| Language             | TypeScript                                            | `^5.7.3`                           |
| Styling              | Tailwind CSS v4 (`@tailwindcss/postcss`)              | `^4.0.9`                           |
| Database & Auth      | Firebase Client SDK / Firebase Admin SDK              | `^13.4.0` / `^13.10.0`             |
| Secrets              | Google Cloud Secret Manager                           | `^8.0.0`                           |
| Payments             | Razorpay                                              | `^2.9.8`                           |
| PDF Generation       | `playwright-core` + `@sparticuz/chromium` + `pdf-lib` | `^1.65.1` / `^158.0.1` / `^1.17.1` |
| QR / Excel           | `qrcode`, `jsqr`, `xlsx`                              | `^1.5.4`, `^1.4.0`, `^0.18.5`      |
| Validation           | `zod`, `react-hook-form`, `@hookform/resolvers`       | `^3.24.2`, `^7.54.2`, `^5.0.1`     |
| Testing              | Vitest                                                | `^5.1.2`                           |
| Linting / Formatting | ESLint (`eslint-config-next`), Prettier               | `^9.21.0`, `^3.5.2`                |

---

## 2. Directory Structure

- `src/app/` — Next.js App Router pages and API routes (~126 `route.ts` endpoints, 330 generated static/dynamic routes).
  - Public & Marketing: `/`, `/about`, `/pricing`, `/features`, `/solutions/[slug]`, `/[topic]`, `/legal`, `/privacy`, `/terms`, `/refund-policy`, `/sla`, `/dpa`, `/security`, `/verify/[verificationId]`
  - Auth & Onboarding: `/login`, `/login/institute`, `/login/student`, `/login/qr`, `/scan-login`, `/register`, `/onboarding/*`
  - Institute Portal (`/institute/*`): Dashboard, Students, Inquiries, Courses, Batches, Attendance, Examinations, Online Exams, Question Bank, Marksheets, Certificates, Finance (Accounts, Collect, Refund, Reverse, Structures, Fee Reminders), Staff, Study Material, Wallet, Settings, Reports.
  - Student Portal (`/student/*`): Dashboard, Course, Attendance, Examinations, Online Exams, Results, Marksheets, Certificates, Fees/Receipts/Transactions, Study Material, Notifications, Profile, Support.
  - Super Admin Portal (`/su/*`): Dashboard, Institutes, Users/Owners/Staff/Students, Billing/Plans/Pricing/Invoices/Subscriptions/Entitlements, Wallets/Reconciliation/Payments/Refunds, Certificate & Marksheet Templates + Studio Editor, Question Bank, Default Courses, Security Center (Access Control, Alerts, Logins, Sessions, Audit Logs), Emergency Ops (Incidents, Lockdown, Maintenance, Recovery), Ghost Data & Data Integrity, Usage/Analytics/Reports, Infrastructure & Feature Flags.
- `src/features/` — Feature-sliced UI client components.
- `src/services/` — Server-side business logic and Firestore Admin SDK operations (wallet, fee, student, exam, certificate, ghost-data, su-platform, emergency, etc.).
- `src/lib/` — Core infrastructure:
  - `src/lib/firebase/` (`admin.ts`, `auth.ts`, `client.ts`, `firestore.ts`, `secret-manager.ts`)
  - `src/lib/security/` (`session.ts`, `permissions.ts`, `tenant.ts`, `razorpay.ts`, `impression.ts`)
  - `src/lib/pdf/` (`certificate-html.ts`, `certificate-presets.ts`, `chromium-certificate-pdf.ts`, `legal-pdf.ts`, `renderer.ts`)
- `src/types/` — Domain TypeScript definitions.
- `src/validation/` — Zod schemas.
- `tests/` — 24 Vitest test suites (144 tests).

---

## 3. Security & Database Architecture

- **Firestore Security Rules (`firestore.rules`)**:
  - **All client writes are disabled (`allow write: if false`)** across all collections. All mutations go through Next.js API routes using Firebase Admin SDK.
  - **Tenant Isolation**: `belongsToInstitute(instituteId)` checks `request.auth.token.instituteId == instituteId` and `isActiveInstitute(instituteId)` verifies `status == 'active'`.
  - **Server-Only Collections**: `login_mappings`, payment gateway config, and webhook events are `allow read, write: if false`.
- **Composite Indexes (`firestore.indexes.json`)**:
  - `students` (`instituteId` ASC, `createdAt` DESC)
  - `wallet_transactions` (`instituteId` ASC, `createdAt` DESC)
  - `audit_logs` (`action` ASC, `createdAt` DESC)
- **Session Management (`src/lib/security/session.ts`)**:
  - Uses Firebase session cookies + a secondary `cd_sid` session ID cookie tracked in `security_sessions` collection for per-device session revocation.
- **Deployment (`next.config.ts`, `vercel.json`)**:
  - Vercel Next.js deployment with `serverExternalPackages: ["playwright-core", "@sparticuz/chromium"]` and `outputFileTracingIncludes` for certificate PDF routes.
  - Security headers configured in `vercel.json`: `X-Content-Type-Options: nosniff`, `X-Frame-Options: SAMEORIGIN`, `Referrer-Policy: strict-origin-when-cross-origin`.
