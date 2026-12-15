# Development Handover — Awaiting approval

**Current gate:** Consolidated P0–P5 plan is prepared. The user requires no implementation yet. **Do not begin implementation until explicit approval of task IDs.**

## Current state

- No application source, UI, CSS, database schema, migrations, or environment files were changed by this audit.
- Backend `npm run typecheck` passed.
- Backend `npm test` passed: 22 test files / 79 tests.
- Frontend has no npm `test` script; five `.mjs` test files are present. Build/browser QA was not run as part of this initial audit.
- No Kilo Code tool/report is accessible in this workspace. Earlier Codex-side independent read-only reviews were used, but are not Kilo work. The Kilo report comparison is explicitly pending; do not claim Kilo-confirmed findings.
- Git status before this audit already showed `D whatsappcrm-frontend/distwwww.zip`. This audit did not restore or alter it.

## Report consolidation status

- Workspace search found historical audits under `whatsappcrm-frontend/` and `whatsapp-crm-backend/docs/`, including audits dated 2026-12-04; none is identified as Kilo's new independent report.
- Codex findings remain captured in `PROJECT_AUDIT.md` and in the P0–P5 plan. “Confirmed by both”, “Kilo-only”, and “conflict” categories cannot be truthfully populated until the Kilo report itself is supplied or made accessible.
- Historical docs were preserved; their stale point-in-time claims are annotated in the current audit, not overwritten.

## Proposed implementation sequence (not authorization)

1. **P0-SEC-01:** Client/operator rotates exposed credentials; Codex coordinates checklist. Do not directly replace encryption key before data re-encryption/recovery plan.
2. **P0-ENV-01:** Validate Redis, production cookie mode, Meta app/config, Google callback, CORS and scraper host. Apply nothing without approval.
3. **P1-ERR-01 then P1-ERR-02:** Codex owns central API/backend error contract; Kilo handles isolated page copy only after contract approval.
4. **P2-MOCK-01 then P2-MOCK-02:** Kilo removes only proven unused files; Codex owns shared `useStore.js`; product owner confirms demo behavior before disabling it.
5. **P3-API-01 then P3-API-02:** Codex verifies core store/API/DB contracts; Kilo migrates supported WhatsApp stores one at a time.
6. **P4-INT-01, P4-INT-02 and P4-OBS-01:** Resolve Meta Ads and Telegram truth/persistence and backend observability after endpoint inventory.
7. **P5-QA-01:** Kilo adds focused tests; Codex runs final functional, visual and persistence acceptance. No completion claim before evidence.

## Approval needed

Before implementation, request: (a) the Kilo report for report-by-report comparison; (b) Kilo tool connection; (c) explicit approval listing task IDs; (d) confirmation of which demo features are intended business functionality. Do not change production environment settings until approved.

## Non-negotiable implementation guardrails

- Preserve current UI design, CSS, layout, typography, colors, and user workflows.
- No database schema changes or migrations without separate explicit approval.
- No broad deletion of mock folders; classify runtime vs dev-only vs test-only vs legitimate catalog/config first.
- Never substitute fake records when a real API request fails; show a safe actionable error/empty state.
- Do not log or expose passwords, access/refresh tokens, provider secrets, query secrets, or raw external-provider payloads to users.
- Before encryption-key rotation, plan and validate re-encryption of existing ciphertext.
- Proposed Kilo tasks are not dispatched until tool connection and approval. Keep unique file ownership per task and review all diffs before testing.

## Known live configuration blockers

Supplied env values indicate `NODE_ENV=development` on Railway, while secure cross-origin refresh-cookie settings are conditional on production mode; production mode in this backend requires a working `REDIS_URL`. Meta frontend/server app IDs/config IDs differ; Google OAuth redirects still point to localhost; and the scraper hostname spelling needs confirmation. These are findings, not changes made here.
