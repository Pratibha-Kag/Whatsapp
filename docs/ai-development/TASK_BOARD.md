# Consolidated Master Task Board

**Updated:** 2026-12-15. **Planning only — WAITING FOR EXPLICIT APPROVAL.** No application implementation is authorized.  
**Kilo status:** No Kilo Code tool/report is available in this workspace. Kilo ownership below is a proposed assignment only; it is not dispatched or completed. Obtain the actual Kilo audit report before marking any finding “confirmed by both”.  
**Global UI lock:** UI impact for every task is **MUST BE NONE** (no visual design, layout, CSS, typography, color, component or workflow changes). Any unavoidable visible error text change must preserve the same component/placement/workflow and be approved as text-only.

## P0 — Security remediation and exposed credentials

### P0-SEC-01 — Rotate credentials disclosed in chat and secure account access

- **Client requirement:** Keep secrets private and protect production.
- **Actual root cause:** Live-looking DB, JWT, encryption, Meta/Google and webhook secrets were pasted in chat. Assume compromised.
- **Exact affected paths/systems:** Railway backend environment; PostgreSQL provider; Meta Developer App; Google Cloud OAuth; webhook configuration; `whatsapp-crm-backend/src/common/utils/crypto.ts` (only for planned encryption key rotation); no source change by default.
- **Proposed solution:** Codex prepares/checks a rotation checklist; client/platform operator rotates DB password, JWT secrets, Meta/Google client secrets, webhook token, and revokes old values. Plan dual-key decrypt/re-encrypt for data encrypted with `ENCRYPTION_KEY`; do not replace it blindly. Never place server secrets under `VITE_` or commit them.
- **Assigned agent:** Codex (coordination/review only; client executes provider credential rotation).
- **File ownership:** Codex may update this documentation only; client owns provider dashboards/env secrets. Kilo has no role in secret custody.
- **Dependencies:** Client identifies impacted provider accounts and encrypted DB fields; a tested backup/recovery procedure; explicit approval.
- **Risk:** Critical.
- **UI impact:** MUST BE NONE.
- **Existing functionality impact:** JWT rotation invalidates sessions; provider secret rotation may interrupt integrations; encryption rotation must preserve decryption of existing tokens.
- **Acceptance criteria:** Disclosed old secrets revoked/rotated; old sessions invalidated as intended; existing encrypted records remain decryptable after controlled re-encryption; no new secret appears in source, docs, logs, or frontend bundle.
- **Required tests:** Secret scan; login after JWT rotation; integration auth smoke tests; decrypt/re-encrypt/restore test in isolated DB; provider webhook verification.
- **Approval status:** WAITING FOR EXPLICIT APPROVAL; no secret rotation performed.

### P0-ENV-01 — Validate production runtime settings before changing deployment

- **Client requirement:** Production auth and integrations must work securely.
- **Actual root cause:** Supplied Railway env used development cookie settings; Redis was commented out while backend requires Redis in production; Meta IDs/config differ; Google callbacks pointed to localhost; scraper hostname needs confirmation.
- **Exact affected paths/systems:** Railway/Netlify env settings; `whatsapp-crm-backend/src/modules/auth/auth.service.ts`; `src/queues/index.ts`; `src/config/env.ts`; `whatsappcrm-frontend/src/lib/metaSdk.js`; provider console URLs.
- **Proposed solution:** Prepare a production-only values checklist; confirm Redis availability before `NODE_ENV=production`; align Meta app/config, Google callback/success redirect and authorized URI; confirm exact scraper hostname and CORS origins. Do not modify deployment values without approval.
- **Assigned agent:** Codex (configuration review); client/platform operator owns actual deployment changes.
- **File ownership:** No source edits planned; platform operator owns host configuration; Codex reviews non-secret names/URL alignment only.
- **Dependencies:** P0-SEC-01, live provider URLs, Redis deployment, explicit approval.
- **Risk:** Critical.
- **UI impact:** MUST BE NONE.
- **Existing functionality impact:** Correct config restores auth/integrations; incorrect changes can cause backend startup failure or sign-in interruption.
- **Acceptance criteria:** Production readiness passes; secure refresh-cookie mode works; OAuth URLs and app IDs match provider setup; no credentials disclosed.
- **Required tests:** Railway `/ready`; Netlify-to-Railway login/refresh; CORS credential test; OAuth sandbox callbacks; scraper health check.
- **Approval status:** WAITING FOR EXPLICIT APPROVAL; no production env changes made.

## P1 — Error handling and user-friendly messages

### P1-ERR-01 — Central API/error contract hardening

- **Client requirement:** Clear errors without exposing technical details or secrets.
- **Actual root cause:** `services/api.js` passes backend text into thrown `Error.message`; backend sends `AppError` messages verbatim and 404 message includes `req.originalUrl`.
- **Exact affected paths:** `whatsappcrm-frontend/src/services/api.js`; `whatsapp-crm-backend/src/middleware/errorHandler.ts`; approved provider wrappers in `src/modules/integrations/integrations.service.ts` and `src/modules/google/goScraper.client.ts`.
- **Proposed solution:** Codex owns a stable client-safe error mapping and sanitized backend response policy, preserving error codes/status/validation details while logging diagnostic context server-side only.
- **Assigned agent:** Codex.
- **File ownership:** Codex exclusively owns `src/services/api.js` and backend `errorHandler.ts`; Kilo must not edit these shared files.
- **Dependencies:** P0 environment/security review; Kilo report comparison; error-code inventory.
- **Risk:** High.
- **UI impact:** MUST BE NONE; text-only messages in existing locations.
- **Existing functionality impact:** Preserve HTTP status, retry/auth behavior, and form validation behavior.
- **Acceptance criteria:** No raw query URL, provider payload, stack, DB detail, or credential reaches client; known errors remain understandable and actionable; logs retain safe diagnostics.
- **Required tests:** Unit tests for validation/AppError/unknown/404 with query values; API service mapping tests; auth refresh regression.
- **Approval status:** WAITING FOR EXPLICIT APPROVAL.

### P1-ERR-02 — Individual active-screen error copy

- **Client requirement:** Every visible error should be clear and user-friendly.
- **Actual root cause:** Active screens directly toast `err.message` and have inconsistent fallback wording.
- **Exact affected paths:** `whatsappcrm-frontend/src/pages/auth/LoginPage.jsx`; `src/pages/Integrations.jsx`; `src/pages/GoogleScraper.jsx`; `src/components/crm/LeadSourceHub.jsx`; `src/components/whatsapp/WhatsAppConnectModal.jsx`; `src/pages/Contacts.jsx`; further call sites to be enumerated from current active route graph.
- **Proposed solution:** Kilo updates only screen-specific message mapping/copy using a shared approved safe error contract; no layout/component redesign.
- **Assigned agent:** Kilo Code (proposed; cannot dispatch until Kilo connection/report available).
- **File ownership:** Kilo owns only the listed page/component files; Codex retains API-service and backend middleware ownership. One page at a time.
- **Dependencies:** P1-ERR-01 contract approved; Kilo tool connected; task approval.
- **Risk:** Medium.
- **UI impact:** MUST BE NONE; preserve message container and workflow.
- **Existing functionality impact:** No request behavior changes; errors should not be swallowed or falsely shown as success.
- **Acceptance criteria:** Errors use plain-language action/next-step text; no raw server messages; success behavior unchanged.
- **Required tests:** Focused component/message tests for 401, validation, network, provider rejection; regression screenshots or DOM assertions confirming same UI structure.
- **Approval status:** WAITING FOR EXPLICIT APPROVAL.

## P2 — Safe removal of unused dummy/mock data

### P2-MOCK-01 — Remove only confirmed-unreferenced mock modules

- **Client requirement:** Remove unnecessary dummy/mock data without breaking real workflows.
- **Actual root cause:** Mock datasets and helpers remain in source; some are intentionally dev/test/demo fixtures, others may be unreachable from active routes.
- **Exact affected paths:** Candidate `whatsappcrm-frontend/src/lib/mockApi.js`; import-graph-confirmed unreferenced files under `src/mock/**` and unrouted legacy pages only after an exhaustive reference scan. Do not assume all `src/mock/**` is unused.
- **Proposed solution:** Kilo creates a reference/use classification, then removes only files proven unreachable and not used by tests/build tooling. Codex verifies import graph and diff.
- **Assigned agent:** Kilo Code (proposed; not dispatched).
- **File ownership:** Kilo exclusively owns approved dead-file candidates; Codex reviews. No shared runtime store/page edits under this task.
- **Dependencies:** Kilo report; active-route/import inventory; explicit approval; T-P5 test baseline.
- **Risk:** Medium.
- **UI impact:** MUST BE NONE.
- **Existing functionality impact:** None expected for genuinely unused files; removal blocked if runtime/test dependency found.
- **Acceptance criteria:** Every deleted file has documented zero runtime/test/build references; build and tests remain green; active routes unaffected.
- **Required tests:** Reference search; frontend production build; all existing `.mjs` tests; active route smoke checks.
- **Approval status:** WAITING FOR EXPLICIT APPROVAL.

### P2-MOCK-02 — Suppress demo business records in production without removing approved demos

- **Client requirement:** Production business records must come from real APIs/database; preserve demo workflows until business use is confirmed.
- **Actual root cause:** Mock fallback is controlled by exact `VITE_USE_API_AUTH === 'true'`; fake scraper records, demo login and simulated Telegram state have direct runtime paths.
- **Exact affected paths:** `whatsappcrm-frontend/src/store/useStore.js`; `src/pages/auth/LoginPage.jsx`; `src/pages/GoogleScraper.jsx`; `src/pages/MetaAds.jsx`; `src/pages/Integrations.jsx`; `src/mock/mockData.js`; `src/store/useWhatsApp*.js`.
- **Proposed solution:** Codex controls shared mode/store source-of-truth; Kilo handles isolated page-level demo suppression only after business-owner confirms which demo features to retain. Ensure API failures show error/empty states, not fake records. Preserve sample templates/config/enums/test fixtures.
- **Assigned agent:** Codex for `useStore.js`; Kilo Code for explicitly assigned page files (proposed, not dispatched).
- **File ownership:** Codex exclusively owns `src/store/useStore.js`; Kilo exclusively owns one approved page file per work window. No simultaneous edits.
- **Dependencies:** Product-owner decision on demo behavior; `VITE_USE_API_AUTH` verified in Netlify; Kilo report; P3 API replacement before disabling dependent demos.
- **Risk:** High.
- **UI impact:** MUST BE NONE.
- **Existing functionality impact:** Demo-login and simulator behavior may be intentionally removed from production; local/test demo behavior is preserved only if approved.
- **Acceptance criteria:** Production mode displays no fake lead/customer/wallet/scrape records; API outage never falls back to plausible fake data; approved demos still work in their intended environment.
- **Required tests:** Build-mode tests for flag true/false/unset; API rejection/no-fake-fallback tests; active routes and role workflows.
- **Approval status:** WAITING FOR EXPLICIT APPROVAL and business confirmation.

## P3 — Store-by-store replacement of dummy business data with actual APIs

### P3-API-01 — Core CRM shared-store API correctness

- **Client requirement:** Core customer/user/lead/contact/wallet/source records must be real and persistent.
- **Actual root cause:** `useStore.js` has API and demo branches; each path needs endpoint/error/persistence verification; API state initialization itself does not prove every action persists.
- **Exact affected paths:** `whatsappcrm-frontend/src/store/useStore.js`; `src/services/api.js` (Codex-owned); matching backend routes/services in `whatsapp-crm-backend/src/modules/{customers,users,leads,contacts,wallet,integrations}/` as verified per action.
- **Proposed solution:** Codex maps each store action to API contract and verifies backend Prisma persistence, tenant scope and API error paths; no schema change or migration without separate approval.
- **Assigned agent:** Codex.
- **File ownership:** Codex owns shared `useStore.js` and API contract changes; no Kilo edits to these paths.
- **Dependencies:** P0 config, P1 API errors, P2 decision on mock fallback, isolated test PostgreSQL DB.
- **Risk:** High.
- **UI impact:** MUST BE NONE.
- **Existing functionality impact:** Preserve filters, CRUD flows, roles, tenant rules, imports/exports and response shapes.
- **Acceptance criteria:** Each approved action survives reload and reads back from correct tenant; API failure never silently reports success or substitutes fake business records.
- **Required tests:** Backend route/service tests; non-production Postgres persistence tests; tenant boundary tests; existing frontend flow regressions.
- **Approval status:** WAITING FOR EXPLICIT APPROVAL.

### P3-API-02 — WhatsApp stores API/persistence mapping

- **Client requirement:** WhatsApp inbox/templates/campaigns/automation/audience data should use actual APIs when product contract supports it.
- **Actual root cause:** Multiple `useWhatsApp*Store.js` modules retain mock initialization and conditional API paths; current end-to-end persistence must be verified store by store.
- **Exact affected paths:** `whatsappcrm-frontend/src/store/useWhatsAppStore.js`; `useWhatsAppTemplateStore.js`; `useWhatsAppCampaignStore.js`; `useWhatsAppAutomationStore.js`; `useWhatsAppAudienceStore.js`; `useWhatsAppSalesAgentStore.js`; matching backend modules only after contract mapping.
- **Proposed solution:** Kilo implements one isolated store at a time against existing endpoints; Codex validates API contract and tenant scope; unsupported operations remain clearly non-live until approved.
- **Assigned agent:** Kilo Code (proposed; not dispatched); Codex reviews contracts.
- **File ownership:** Kilo owns one named store per task slice; Codex owns shared `useStore.js`/`services/api.js`; no parallel store edits.
- **Dependencies:** P0–P2; per-store backend endpoint and data ownership confirmed.
- **Risk:** High.
- **UI impact:** MUST BE NONE.
- **Existing functionality impact:** Preserve inbox composer, templates, campaign workflows, automations and audience selection; no false success.
- **Acceptance criteria:** Data is tenant-scoped, persistent and read back after reload; no seed fixtures appear in production API mode.
- **Required tests:** Store unit tests, backend API tests, tenant tests and browser regression by feature.
- **Approval status:** WAITING FOR EXPLICIT APPROVAL.

## P4 — Incomplete integrations and backend error observability

### P4-INT-01 — Persist Meta Ads campaign controls

- **Client requirement:** Existing Meta Ads actions use real backend state or are not represented as completed.
- **Actual root cause:** `MetaAds.jsx` campaign status and budget edits update local component state; “OAuth connected (Sandbox)” is not live OAuth.
- **Exact affected paths:** `whatsappcrm-frontend/src/pages/MetaAds.jsx`; `whatsappcrm-frontend/src/store/useStore.js` (workspace settings endpoint only; Codex-owned); `whatsapp-crm-backend/src/modules/integrations/integrations.routes.ts`; `src/modules/integrations/integrations.service.ts`. Existing backend endpoint persists workspace fields, not campaign status/budget; a real campaign-provider endpoint must be separately verified before implementation.
- **Proposed solution:** Kilo maps controls to existing persistence/API endpoints; Codex approves contract; no schema changes. If endpoint/integration is absent, seek business approval for a non-disruptive way to prevent a false live claim.
- **Assigned agent:** Kilo Code (proposed; not dispatched), Codex API-contract reviewer.
- **File ownership:** Kilo owns `MetaAds.jsx` for this task only; Codex owns any shared backend/API contract. Task must complete before overlapping P2 page edits.
- **Dependencies:** P3 API map, Meta developer app alignment, explicit Meta feature requirements.
- **Risk:** High (ad account/budget controls).
- **UI impact:** MUST BE NONE.
- **Existing functionality impact:** Budget/status controls must persist or report failure; never send/alter real ad spend without confirmation and backend safeguards.
- **Acceptance criteria:** Update reads back from DB after reload for correct tenant; sandbox state not described as live OAuth.
- **Required tests:** API contract, persistence, permissions/tenant tests and sandbox Meta OAuth regression.
- **Approval status:** WAITING FOR EXPLICIT APPROVAL.

### P4-INT-02 — Telegram / other simulated integration truthfulness

- **Client requirement:** Integration status/actions reflect real connection and persistence.
- **Actual root cause:** `Integrations.jsx` contains fixed Telegram details, simulated connected state and local rate-limit controls; backend route availability for Telegram needs verification.
- **Exact affected paths:** `whatsappcrm-frontend/src/pages/Integrations.jsx`; `whatsappcrm-frontend/src/store/useWhatsAppStore.js`; `whatsapp-crm-backend/src/modules/channels/channels.routes.ts`; `src/modules/channels/channels.controller.ts`; `src/modules/channels/channels.service.ts`; `src/modules/integrations/integrations.routes.ts`; `src/modules/integrations/integrations.service.ts`. Current channels routes appear to implement WhatsApp rather than a full Telegram connect flow; verify before claiming backend support.
- **Proposed solution:** Kilo audits/maps existing route support and implements only supported backend persistence. If Telegram backend service is absent, do not invent schema/API; get client decision before altering the user workflow.
- **Assigned agent:** Kilo Code (proposed; not dispatched); Codex approves API contract.
- **File ownership:** Kilo owns `Integrations.jsx` in a separate, sequential task window; Codex owns shared stores/API contract.
- **Dependencies:** Product confirmation that Telegram is required; P0 env; API capability inventory; approval for any new endpoint/schema.
- **Risk:** High.
- **UI impact:** MUST BE NONE.
- **Existing functionality impact:** No claim of connection unless provider/API verification succeeds; preserve existing navigation and workflows.
- **Acceptance criteria:** Connection/status/settings persist and are fetched from backend, or unsupported behavior remains explicitly identified as non-live without UI redesign.
- **Required tests:** Integration service tests, tenant tests, reload test and provider sandbox if configured.
- **Approval status:** WAITING FOR EXPLICIT APPROVAL.

### P4-OBS-01 — Safe backend error observability

- **Client requirement:** Operators can diagnose failures without leaking internal details to users.
- **Actual root cause:** AppError/provider failures may expose provider details; 404 exposes URL; backend logging exists but correlation/sanitization coverage needs verification.
- **Exact affected paths:** `whatsapp-crm-backend/src/middleware/errorHandler.ts`; `src/config/logger.ts`; `src/app.ts`; error-producing integration/scraper services.
- **Proposed solution:** Codex reviews sanitized structured logs, request correlation and safe response mapping; no credentials/raw provider bodies in logs.
- **Assigned agent:** Codex.
- **File ownership:** Codex owns backend observability/error middleware after P1-ERR-01; Kilo does not edit these shared paths.
- **Dependencies:** P1-ERR-01; logging/retention policy confirmation.
- **Risk:** High (privacy/security).
- **UI impact:** MUST BE NONE.
- **Existing functionality impact:** Response status/code stays compatible; diagnostic logging improves without added user workflow.
- **Acceptance criteria:** User responses are safe; operators can correlate a failed request with redacted logs; secrets and query tokens are redacted.
- **Required tests:** Logger redaction tests, 404 query tests, production-mode 4xx/5xx tests, request ID propagation check.
- **Approval status:** WAITING FOR EXPLICIT APPROVAL.

## P5 — Full regression and acceptance testing

### P5-QA-01 — Final acceptance and release gate

- **Client requirement:** Verify no UI/functionality regressions and actual persistence before declaring complete.
- **Actual root cause:** Current backend suite passes with many mocks; frontend test script absent; no authenticated production-like acceptance run was performed in the initial audit.
- **Exact affected paths:** `whatsappcrm-frontend/tests/**`; frontend test runner/package script only if approved; `whatsapp-crm-backend/tests/**`; test configuration; `docs/ai-development/**`.
- **Proposed solution:** Kilo writes focused isolated tests for assigned changes; Codex owns final regression/release checklist and verifies API/DB readback, screenshots/diff constraints and production env readiness.
- **Assigned agent:** Kilo Code for focused tests (proposed); Codex for final verification.
- **File ownership:** Kilo owns test-only paths; Codex owns acceptance documentation/final integration; do not edit app files during QA.
- **Dependencies:** All approved P0–P4 tasks; isolated staging credentials and test DB; Kilo connection/report.
- **Risk:** High for release decision; tests themselves medium.
- **UI impact:** MUST BE NONE; visual snapshots compared to baseline.
- **Existing functionality impact:** All existing approved workflows must pass; anything not tested is reported as unverified.
- **Acceptance criteria:** Backend typecheck/tests pass; frontend build/tests pass; key roles/routes/errors/auth integrations work; DB persistence and tenant isolation demonstrated; visual snapshots show no design/layout change; secrets scan clean.
- **Required tests:** Existing backend 22-file/79-test baseline plus new tests; frontend build and five existing `.mjs` tests; authenticated Playwright journeys; isolated PostgreSQL persistence; no production DB writes.
- **Approval status:** WAITING FOR EXPLICIT APPROVAL.

## Consolidation history and report comparison

- Original initial audit task IDs (`T-ERR-01`, `T-MOCK-01`, `T-API-01`, `T-ENV-01`, `T-TEST-01`) are superseded by the prioritized tasks above but retained below for historical traceability.
- No Kilo report file/message was accessible in this workspace at consolidation time. Both-confirmed, Kilo-only, and Codex-vs-Kilo conflicts therefore remain unclassified; Codex findings are retained without pretending independent confirmation.
- Older audit docs under `whatsappcrm-frontend/` and `whatsapp-crm-backend/docs/` are dated historical snapshots, not an identified Kilo report.

---

## Historical initial audit task proposal (superseded)

## T-ERR-01 — Safe and consistent user-facing errors

- **Objective:** Make validation/API/provider failures clear and actionable without exposing internals.
- **Root cause:** API layer propagates backend `error.message`; many active screens display it raw. Backend returns `AppError` messages verbatim, and 404 includes `req.originalUrl`.
- **Affected paths:** `whatsappcrm-frontend/src/services/api.js`; active pages/components that toast `err.message` (initial focus: `pages/auth/LoginPage.jsx`, `pages/Integrations.jsx`, `pages/GoogleScraper.jsx`, `components/crm/LeadSourceHub.jsx`); `whatsapp-crm-backend/src/middleware/errorHandler.ts`; provider wrappers in `src/modules/integrations/integrations.service.ts` and `src/modules/google/goScraper.client.ts`.
- **Proposed agent:** Kilo Code after connection/approval; Codex owns cross-layer contract review.
- **File ownership:** Kilo owns frontend mapping/pages; Codex owns backend error contract/middleware. No concurrent edits to shared files.
- **Implementation instructions:** Keep error codes/status/API contract stable where possible; map known errors to safe user text; retain provider detail only in restricted logs; do not leak full URLs/query values. No broad refactor.
- **Risk:** High (auth, integrations, and user-visible failure behavior).
- **Acceptance criteria:** User gets clear field/action guidance for validation, auth, network, and provider failures; no raw stack/secret/query/provider internals in UI responses; backend logs retain actionable diagnostics.
- **Testing requirements:** Backend unit tests for Zod/AppError/unknown/404 responses including query strings; frontend tests for API error mapping and representative toasts; regression of login/refresh and integration flows.

## T-MOCK-01 — Remove/disable production demo data and simulation paths

- **Objective:** Prevent fake business records and pretend operations from being presented as live production records.
- **Root cause:** Extensive `src/mock/**` data and demo-mode fallback controlled by `VITE_USE_API_AUTH`; selected active screens also hardcode simulated behavior outside that branch.
- **Affected paths:** `whatsappcrm-frontend/src/services/api.js`; `src/store/useStore.js`; `src/mock/mockData.js`; `src/mock/whatsapp/**`; `src/store/useWhatsApp*.js`; `src/pages/auth/LoginPage.jsx`; `src/pages/GoogleScraper.jsx`; `src/pages/MetaAds.jsx`; `src/pages/Integrations.jsx`; `src/pages/Customers.jsx`; related active UI components. Confirm active-route relevance before editing any legacy file.
- **Proposed agent:** Kilo Code after connection/approval. Codex reviews business-data/configuration boundaries.
- **File ownership:** Kilo owns mock-mode/auth/demo source paths; Codex owns the production policy checklist. Keep one editor per path; no blanket deletion of `src/mock/**` until imports and test-only uses are mapped.
- **Implementation instructions:** Gate demo behaviors to explicit development/test builds or remove only after confirming replacement; preserve enums, legitimate catalogs/config, sample import templates, and test fixtures; no schema changes. Ensure API failure shows an error/empty state, never substitutes plausible fake CRM data.
- **Risk:** High (login availability, existing UI workflows, data semantics).
- **Acceptance criteria:** Production build uses real API records; no demo credentials or fake leads/customers/wallet/scraper results appear in live mode; static legitimate config remains; local development/test demo behavior is intentionally documented.
- **Testing requirements:** Build-mode tests for API flag true/false/unset; active route smoke tests; verify no fake records after API errors; test fixtures remain isolated.

## T-API-01 — Close active API/persistence gaps

- **Objective:** Ensure active controls either persist through the backend or clearly do not claim a real completed operation.
- **Root cause:** Some controls are component-local simulated state even in API mode.
- **Affected paths:** `whatsappcrm-frontend/src/pages/MetaAds.jsx` (campaign pause/budget local state and Sandbox connection); `src/pages/Integrations.jsx` (Telegram local state/status); `src/pages/Customers.jsx` (static catalog/defaults: product owner decision required); optionally `ExternalSoftwareIntegrations.jsx` after endpoint-to-control mapping.
- **Proposed agent:** Kilo Code after connection/approval; Codex owns API/data-contract review.
- **File ownership:** Kilo owns each page only after confirming backend endpoint/contract; Codex owns any shared backend endpoint or contract. Avoid overlap with T-MOCK-01 by sequencing and explicit file ownership.
- **Implementation instructions:** Map each visible action to an existing persistent endpoint first. Do not invent a backend contract or change schema without approval. If a real integration is not implemented, disable/label the operation without changing the established workflow/UI design unless approved.
- **Risk:** High (advertising budgets, tenant state, external integrations).
- **Acceptance criteria:** Successful writes are read back from the backend after reload and scoped to the correct tenant; failed writes do not show success; unsupported integration actions are not represented as connected/complete.
- **Testing requirements:** API contract tests, tenant-isolation tests, persistence verification against a non-production PostgreSQL database, UI reload regression.

## T-ENV-01 — Production configuration and credential remediation

- **Objective:** Restore secure cross-origin auth and align OAuth/service endpoints without exposing secrets.
- **Root cause:** Supplied backend env uses development cookie semantics; production requires Redis; Meta IDs/config IDs differ; Google OAuth redirects are localhost; credentials were disclosed in conversation.
- **Affected paths:** Railway environment settings (not source files); `whatsapp-crm-backend/src/modules/auth/auth.service.ts`; `src/queues/index.ts`; `src/config/env.ts`; Meta/Google cloud console settings; Netlify frontend build env.
- **Proposed owner:** Client/platform operator for credential rotation and host settings; Codex/Kilo can review changes after approval. No source owner until a code change is specifically approved.
- **File ownership:** Environment values are owned by the platform operator; never put backend secrets in repository/docs or `VITE_` variables. Codex owns review, not credential handling.
- **Implementation instructions:** Rotate exposed secrets; plan encryption-key migration; configure Redis before production mode; align callback URLs and Meta app/config; verify CORS and exact scraper URL. Do not paste new secret values into chat.
- **Risk:** Critical (database, sessions, encrypted integration tokens, external OAuth).
- **Acceptance criteria:** Old disclosed credentials revoked/rotated; production cookie settings are secure and usable cross-site; Redis readiness passes; OAuth callbacks match provider registrations; no secret is in client bundle or committed docs.
- **Testing requirements:** Backend readiness endpoint; browser login/refresh across Netlify↔Railway origins; OAuth callback smoke test in provider sandbox; secret scanning; encryption decrypt/re-encrypt verification before key retirement.

## T-TEST-01 — Regression and persistence coverage

- **Objective:** Make changes verifiable without changing UI or schema.
- **Root cause:** Backend tests pass against extensive mocks; frontend has five standalone `.mjs` tests but no test script; no verified end-to-end DB/OAuth/live-cookie path in this audit.
- **Affected paths:** `whatsappcrm-frontend/package.json`, `whatsappcrm-frontend/tests/**`, backend `tests/**`, test configuration, CI configuration if present.
- **Proposed agent:** Kilo Code after connection/approval; Codex reviews test scope.
- **File ownership:** Separate frontend test harness from backend tests; do not edit application files concurrently with T-ERR-01/T-MOCK-01.
- **Implementation instructions:** Add targeted coverage only after approval; no dependency or architecture change unless required and approved; use isolated test DB/service doubles.
- **Risk:** Medium.
- **Acceptance criteria:** Automated tests cover API-mode selection, safe errors, demo suppression, tenant persistence, and key active routes without using production data.
- **Testing requirements:** Existing backend typecheck and 22-file/79-test suite remain green; added frontend tests run via an explicit documented command; separate staging persistence smoke test.
