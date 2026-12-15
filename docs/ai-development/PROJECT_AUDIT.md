# Project Audit — Read-only baseline

**Audit date:** 2026-12-15  
**State:** Initial audit complete; implementation is **not approved and has not started**.  
**Scope:** Active React frontend, Express/Prisma backend, Go scraper, environment/configuration, available tests, and prior audit notes. No schema changes, migrations, or application source edits were made.

## Executive summary

The project has real backend/API/Prisma paths, but it is **not free of mock/demo data or simulated functionality**. Whether many CRM records use real data depends on `VITE_USE_API_AUTH` being exactly `true` in the frontend build environment. Some demo behavior remains visible or usable even in API mode. There are also persistence gaps for some active controls and inconsistent user-facing error handling.

### Architecture and verification

- Active frontend router: `whatsappcrm-frontend/src/App.jsx` (role-based React Router routes).
- Frontend API switch: `whatsappcrm-frontend/src/services/api.js`; `isApiAuthEnabled()` is true only when `VITE_USE_API_AUTH === 'true'`.
- State/data layer: `whatsappcrm-frontend/src/store/useStore.js`, `src/store/useWhatsApp*.js`, and `src/mock/**`.
- Backend: Express/TypeScript with Prisma/PostgreSQL; service code contains real Prisma CRUD/API paths. API errors are centralized in `whatsapp-crm-backend/src/middleware/errorHandler.ts`.
- Scraper: `google-scraper/google-maps-scraper` is a Go sidecar. Its runtime scrape path uses scraped results; mock repositories and raw fixtures are in tests/testdata.
- **Backend checks run:** `npm run typecheck` passed; `npm test` passed (**22 test files, 79 tests**). The tests use in-memory/mock Prisma patterns in many integration-named suites; this does not prove persistence against the deployed PostgreSQL database.
- **Frontend checks:** five `.mjs` test files exist, but frontend `package.json` has no `test` script. A production build/browser test was not run during this read-only audit to avoid changing generated output or relying on a live authenticated session.
- No Kilo Code tool/connection was available in this workspace. Independent read-only reviewers were used instead; this is not represented as a Kilo audit.

## Findings

### AUD-01 — Mock/dummy data is present and can become runtime data (High)

- `whatsappcrm-frontend/src/mock/mockData.js` contains mock leads, contacts, users, customer accounts, notifications, wallet transactions, scraper records, Meta Ads data, demo credentials, and related defaults.
- `src/store/useStore.js` selects mock initial state when API auth is off; API mode initializes most CRM record collections empty and expects API fetches.
- Therefore, if a Netlify build omits or mis-sets `VITE_USE_API_AUTH`, the demo branch can be bundled/used. The local env file previously inspected had this set to true; the Netlify build variable itself is not available for verification here.
- `src/pages/GoogleScraper.jsx` has a demo-only branch which fabricates scraper results when API auth is disabled. `src/pages/MetaAds.jsx` uses sample campaigns in demo mode.
- Other simulated/runtime examples: `src/pages/Integrations.jsx` initializes a fixed Telegram bot and “Connected (Simulated)” state; `src/pages/Customers.jsx` uses a hardcoded software catalog/defaults. Some of these are business configuration/presentation defaults rather than fake customer records and require product-owner confirmation before removal.
- `src/pages/auth/LoginPage.jsx` includes a “Quick Access Demo” flow and hardcoded API-mode demo login values. Production availability/credentials must be reviewed; do not expose default/demo login paths unintentionally.
- `src/lib/mockApi.js` appears unreferenced in active source; `AIChatWidget.jsx`, `GlobalFilterBar.jsx`, and many legacy role-specific pages appear unmounted from the active router. They should be classified as dead/legacy code separately, not assumed to affect the current route.

### AUD-02 — API-backed features with local-only or simulated behavior (High)

- `src/pages/MetaAds.jsx`: campaign status and budget edits mutate component-local state (`setCampaigns`) and do not persist through `updateMetaAdsWorkspace`; the “OAuth connected (Sandbox)” handler is a simulation. API fetch exists, but that does not make each visible action persistent.
- `src/pages/Integrations.jsx`: Telegram connection status, username/token presentation, and rate-limit settings are local simulated state; no persistent Telegram integration flow is evident on this screen.
- `src/pages/GoogleScraper.jsx`: API mode calls backend/Go sidecar, while API-off mode produces fake records. Keep those paths clearly separated.
- `src/pages/Customers.jsx`: customer data is fetched in API mode, but product catalog/form defaults are local hardcoded configuration.
- Backend source uses Prisma across many service modules; the backend reviewer found no broad runtime fake lead/contact seed path outside the explicit seed command. `prisma/seed.ts` seeds dev Acme/admin/agent fixture records when the separate `db:seed`/`seed` command runs; it is not automatically invoked by the frontend build. Production seeding requires an explicit `SEED_SUPERADMIN_PASSWORD` of at least 12 characters.
- Wallet payment behavior is not silently fake in production according to backend inspection: missing payment credentials block the non-test path. Preserve this distinction from test-only simulation.

### AUD-03 — Error messages are not consistently user-friendly (High)

- `src/services/api.js` forwards `payload.error.message` to thrown errors. Many active pages/components display `err.message` directly in toast or inline error UI. External provider/service details can therefore reach users instead of a stable, actionable message.
- Backend `src/middleware/errorHandler.ts` has useful central handling: Zod errors become a validation response; unknown errors become generic in production. However, `AppError` messages are returned verbatim, and `notFoundHandler` includes `req.originalUrl` in a client-visible 404 (which can include query parameters). Provider errors are wrapped into `BadRequestError` in some integration paths.
- Review should separate safe validation/action messages from internal provider, database, stack, URL/query, and credential details; keep diagnostic specifics in protected logs.

### AUD-04 — Live environment configuration has high-impact issues (High; based on supplied values)

- The supplied Railway backend env has `NODE_ENV=development`. Backend `buildRefreshCookieOptions()` uses `secure=false` and `SameSite=Lax` outside production; with Netlify frontend and Railway API on different sites, refresh-cookie behavior can fail. This matches the previously observed “Refresh token is required” symptom. MDN documents that SameSite controls sending cookies on cross-site requests; `None` requires `Secure`.
- Do **not** flip only `NODE_ENV` without configuring Redis: `src/queues/index.ts` deliberately fails startup/readiness in production when `REDIS_URL` is absent.
- Frontend and backend Meta App IDs/config IDs in the supplied env differ. They must refer to the same intended Meta app/config; the frontend values are public client config, not secrets.
- Google OAuth callback and success redirect in the supplied env point to localhost. Production callback should match the backend callback route exactly and be authorized in Google Cloud; success redirect should point to the live frontend.
- The supplied `GOOGLE_SCRAPER_URL` hostname spelling should be compared with the actual Railway service domain.
- **Secret incident:** live-looking database credentials, JWT secrets, encryption key, Meta/Google client secrets, and webhook verification token were pasted into chat. Treat them as exposed and rotate. Rotate encryption keys only with a data re-encryption/dual-key plan; replacing directly may make stored ciphertext unreadable. Do not copy secret values into this audit document or any `VITE_` setting. Vite documents that `VITE_*` values are embedded/exposed in the client bundle.

### AUD-05 — Test/coverage limitations (Medium)

- Backend typecheck and its current test suite pass, but test suites commonly inject mocked Prisma stores and do not establish deployed DB persistence, OAuth callbacks, cross-site cookie behavior, or real external integrations.
- Frontend has five `.mjs` tests but no package test command; broad UI/API error behavior is not covered by a standard frontend suite.
- A real DB persistence check, authenticated browser smoke test, Netlify build-variable check, and Railway readiness/Redis check remain outstanding and require a safe test environment/credentials.

## Prior documentation reviewed

- `whatsappcrm-frontend/FRONTEND_QA_AUDIT.md` and `FINAL_PRE_BACKEND_PROJECT_AUDIT.md` were reviewed as historical records. They contain useful design decisions and known-gap history, but some statements (e.g. API client being only a mock stub) do not match the current `src/services/api.js` and current API-enabled stores. Keep those original documents unchanged; this dated audit is the current baseline rather than silently rewriting the historical audit.
- `docs/ai-development/` did not previously exist; the requested audit-management docs are created alongside this baseline.

## Scope notes

This is a source/config/test audit, not a complete authenticated production runtime test. No external API secrets were used, no live DB was queried, no migration was run, and no application source file was changed.

## Consolidation addendum — 2026-12-15

### Report availability and comparison status

The workspace and currently connected tools were searched for a Kilo Code report. No Kilo report file or Kilo Code tool/connection is present in the accessible workspace. Consequently, the requested two-report comparison is **pending the actual Kilo report**; this document does not invent Kilo findings.

| Comparison category | Current evidence |
|---|---|
| Confirmed by both Codex and Kilo | Cannot verify until Kilo report is supplied. |
| Codex-only / available report | AUD-01 through AUD-05 above are the findings verified by Codex and its independent read-only reviewers. |
| Kilo-only | Unknown; Kilo report unavailable. |
| Codex-vs-Kilo conflicts | None can be established without Kilo report. |
| Further verification | Netlify/Railway deployed settings, cross-origin login/refresh, real PostgreSQL persistence, external OAuth callbacks, actual scraper host, active mock-data import reachability, and UI flows under authenticated production-like test accounts. |

### Historical-document conflicts (not Kilo comparisons)

Several older docs under `whatsappcrm-frontend/` and `whatsapp-crm-backend/docs/` describe the API client as a mock-only stub with no network calls. That was a historical observation dated 2026-12-04; the current `whatsappcrm-frontend/src/services/api.js` contains `fetch()` requests and `VITE_API_BASE_URL` handling. Treat the old statements as point-in-time, not as current state. Similarly, older reports describing zero frontend tests predate the five `.mjs` test files currently present, although the frontend still has no npm `test` script.

### Master-task prioritization

The new proposed master task board is in `docs/ai-development/TASK_BOARD.md`, organized P0–P5. It remains **planning only** and requires explicit approval before implementation. No production environment or source changes were made as part of this consolidation.
