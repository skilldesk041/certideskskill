# CertiDesk Android development progress

## Phase 1

- Added a native Kotlin and Compose Material 3 application in android/ with the Gradle wrapper, version catalog, Android manifest, adaptive icon, splash, light and dark theme, and release signing configuration.
- Native sign-in uses Firebase Authentication and existing CertiDesk device sessions. An origin-scoped OkHttp cookie jar accepts the session cookies over HTTPS and protects persisted values with an Android Keystore key. Firebase client authentication is cleared after session exchange. Revoked or expired CertiDesk sessions require sign-in rather than an automatic session exchange.
- Added native Overview and Account navigation, email reset and the existing student and institute forced-password-change flow. The backend overview returns a limited DTO with dashboard metrics and enforces tenant and permission checks. No admin mutations are exposed through the mobile endpoint.
- Removed the fallback Super Admin credential and consolidated the existing session heartbeat to at most one update per minute in steady state. Production needs a configured server-only Super Admin secret before rollout.
- Existing web application is a Next.js App Router deployment. Role access uses shared Firebase sign-in, HTTP-only session cookies, a separate device identifier, tenant resolution, permission checks, and the emergency policy layer. Academic and accounting business rules remain server-side. Existing document routes generate PDF on the server. Razorpay orders, verification and wallet settlement remain server-managed.

## Feature parity checklist

| Web feature                                                                                     | Android destination         | Server contract and status                                                                                                            |
| ----------------------------------------------------------------------------------------------- | --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| Identifier lookup and portal sign-in                                                            | Native sign-in              | Implemented against POST /api/auth/resolve-identifier and POST /api/auth/session                                                      |
| Session restoration, logout, account                                                            | Account                     | Implemented against GET /api/auth/session and POST /api/auth/logout                                                                   |
| Forced student and institute password change                                                    | Native password-change form | Existing POST /api/student/change-password and POST /api/institute/change-password                                                    |
| Institute, Student, Super Admin dashboards                                                      | Overview                    | Implemented read-only via GET /api/mobile/v1/overview. Deployment and real-account verification pending                               |
| Institute student directory, admission, inquiries, courses, batches, attendance                 | Institute operations        | Pending. Reuse /api/institute/students, inquiries, courses, batches and attendance, with paginated native forms                       |
| Collect, refund, receipts, dues, accounting, Udhar, wallet, reports                             | Finance                     | Pending. Reuse institute finance and Udhar routes and server ledgers                                                                  |
| Questions, exams, results, marksheets, certificates                                             | Academic operations         | Pending. Reuse server exam rules, admin document and PDF routes                                                                       |
| Student course, profile, attendance, payments, study material, notifications, support, settings | Student portal              | Pending. Package existing student portal services into mobile DTOs where a JSON API is absent                                         |
| Student exams, answer sync, deadline, outcomes                                                  | Native exam                 | Pending. Reuse student exam attempt and answer APIs with server deadlines                                                             |
| Super Admin institutes, subscriptions, billing, pricing, wallets, users and defaults            | Platform management         | Pending. Reuse /api/su endpoints and current step-up checks                                                                           |
| Super Admin templates, reports, audit, security, emergency, system health, settings             | Platform controls           | Pending. Use narrow delegated APIs and existing recent-auth enforcement                                                               |
| Payments, QR, verified App Links, Google Sign-In, biometrics, device management                 | Native integrations         | Pending. Existing Razorpay, auth/qr and auth/sessions server flows remain available for future integration                            |
| Push, sync, offline cache, downloads, printing, sharing                                         | Native platform services    | Pending. FCM, Crashlytics, Room, DataStore, WorkManager, CameraX, ML Kit and Coil will be added when the related screens consume them |

## Tests and blockers

Gradle Wrapper 8.13 starts on Windows with JDK 17. The combined clean, debug, unit test, lint and release bundle checks were attempted. The configured Windows Android SDK path is missing, so compilation and emulator verification are still pending. Kotlin role routing tests are included.

Web type-check, changed-file lint, and 15 focused overview, Institute Portal, and Super Admin tests passed. Real Android sign-in requires the Android Firebase registration, deployed backend changes, and an approved test account. Release signing credentials are intentionally local. See the [Android README](android/README.md) for setup.
