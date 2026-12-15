# Consolidated File Ownership Plan

**Applies only after explicit client approval.** No implementation owner is active. Kilo Code is not connected in the current tool environment and its report was not found; Kilo assignments are proposed, not dispatched. One writer per file at a time.

## Master exclusive ownership by priority

| Task | Proposed assigned agent | Exclusive paths / systems | Review and sequencing |
|---|---|---|---|
| P0-SEC-01 | Codex (coordinate only); client executes secret rotation | Provider consoles/env secret settings; no application source ownership | Never share secrets; encryption-key rotation requires dual-key/re-encryption plan. |
| P0-ENV-01 | Codex (review only); client/platform operator applies config | Railway/Netlify/Meta/Google settings; no source by default | No production setting changes without approval; Redis readiness before production mode. |
| P1-ERR-01 | Codex | `whatsappcrm-frontend/src/services/api.js`; `whatsapp-crm-backend/src/middleware/errorHandler.ts`; approved backend wrappers | Kilo must not edit these shared central files. |
| P1-ERR-02 | Kilo Code (proposed) | Only approved screen-specific error call sites (LoginPage, Integrations, GoogleScraper, LeadSourceHub, ConnectModal, Contacts) | Runs after P1-ERR-01; one screen file at a time; do not touch API boundary. |
| P2-MOCK-01 | Kilo Code (proposed) | Only import-graph-confirmed unused mock/helper files, initial candidate `src/lib/mockApi.js` | No runtime store/page ownership; deletion requires zero references and test proof. |
| P2-MOCK-02 | Codex on shared store; Kilo Code for approved page-only paths | Codex: `whatsappcrm-frontend/src/store/useStore.js`. Kilo: one of `LoginPage.jsx`, `GoogleScraper.jsx`, `MetaAds.jsx`, `Integrations.jsx`, `Customers.jsx` per sequential slice | Product confirms which demos remain; Kilo never edits `useStore.js`; P2 completes before overlapping P3/P4 page work. |
| P3-API-01 | Codex | `whatsappcrm-frontend/src/store/useStore.js`; API-contract notes; corresponding backend contract only if approved | Same `useStore.js` ownership as P2-MOCK-02; execute sequentially, no simultaneous edits. |
| P3-API-02 | Kilo Code (proposed) | One named `src/store/useWhatsApp*Store.js` per slice | Codex reviews backend endpoint and tenant contract; no overlapping store edits. |
| P4-INT-01 | Kilo Code (proposed); Codex approves API contract | `whatsappcrm-frontend/src/pages/MetaAds.jsx`; backend service/route assigned separately after inventory | Wait until P2 page demo handling is closed; no unauthorized spending/schema changes. |
| P4-INT-02 | Kilo Code (proposed); Codex approves API contract | `whatsappcrm-frontend/src/pages/Integrations.jsx`; backend channel/integration files only after endpoint mapping | Separate sequential window from P2/P1 edits; no false live-connect state. |
| P4-OBS-01 | Codex | `whatsapp-crm-backend/src/middleware/errorHandler.ts`, `src/config/logger.ts`, `src/app.ts` | After P1-ERR-01; Kilo does not edit backend observability files. |
| P5-QA-01 | Kilo Code (focused tests); Codex (final regression) | Kilo: `whatsappcrm-frontend/tests/**` and specifically assigned backend test files. Codex: QA/handover docs only | Test-only ownership during QA; Codex approves release after visual, auth, API and DB checks. |

## Shared-file and no-concurrency rules

- `services/api.js`, `useStore.js`, backend `errorHandler.ts`, `MetaAds.jsx`, and `Integrations.jsx` have exactly one active writer at a time.
- P2 and P3/P4 tasks with overlapping UI files run sequentially, not concurrently.
- Kilo assignments remain pending tool connection and explicit task approval. If Kilo cannot be connected, ask the client whether Codex may implement those isolated slices; do not silently reassign.
- No schema edits, migrations, CSS, layout, UI redesign, or workflow changes are included in these assignments.

## Historical initial-audit ownership table (superseded)

| Task | Proposed owner | Exclusive candidate paths | Reviewer / coordination | Guardrails |
|---|---|---|---|---|
| T-ERR-01 frontend | Kilo Code (pending) | `whatsappcrm-frontend/src/services/api.js`; approved active page error call sites only | Codex | No route/UI/CSS redesign; map safe messages and preserve status/code semantics. |
| T-ERR-01 backend | Codex (pending approval) | `whatsapp-crm-backend/src/middleware/errorHandler.ts`; approved provider-to-AppError wrappers | Kilo reviews if connected | Keep API contract stable; do not return query URLs or provider internals. |
| T-MOCK-01 | Kilo Code (pending) | `whatsappcrm-frontend/src/pages/auth/LoginPage.jsx`; `src/pages/GoogleScraper.jsx`; `src/pages/MetaAds.jsx`; `src/pages/Integrations.jsx`; separately approved store/mock data paths | Codex | No blanket mock-folder deletion; preserve test fixtures/configuration and verify active routes. |
| T-API-01 | Kilo Code (pending) | One page at a time: `src/pages/MetaAds.jsx`, then `src/pages/Integrations.jsx`; backend service/route files assigned separately only after contract confirmation | Codex | No schema/migration; API writes must be tenant-scoped and verified after reload. |
| T-ENV-01 | Client/platform operator | Railway/Netlify/provider dashboards; no secrets committed to repo | Codex review only | Never share secret values; encryption-key change requires a re-encryption plan. |
| T-TEST-01 frontend | Kilo Code (pending) | `whatsappcrm-frontend/tests/**`, frontend test config/package script if approved | Codex | Avoid app-source edits in parallel; no unnecessary dependencies. |
| T-TEST-01 backend | Codex or Kilo (to be assigned) | Specific backend test files only, coordinated before work | Other owner reviews | No real production DB; use isolated test services/DB. |

## Shared-file conflict rules

- `src/services/api.js`, `src/middleware/errorHandler.ts`, and broad store files are shared/high-impact; they require a named owner and no concurrent edits.
- T-MOCK-01 and T-API-01 overlap on `MetaAds.jsx` and `Integrations.jsx`; schedule them sequentially or split by explicit hunks with one owner at a time.
- `src/mock/**` ownership is not granted until import graph and runtime/demo/test use are documented.
- Any ownership change must be recorded in `TASK_BOARD.md` before implementation begins.
