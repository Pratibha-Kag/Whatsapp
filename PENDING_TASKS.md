# Prioritized Pending Tasks

> **Priority Legend:** `P0` Critical (blocks production/security) · `P1` High (needed for full production readiness) · `P2` Medium (cleanup/reliability) · `P3` Low (polish/tech debt)

| Priority | Task | Module | Affected Files | Dependencies | Est. Effort |
| :---: | :--- | :--- | :--- | :--- | :---: |
| **P0** | **Live Production E2E Smoke Test (Auth, CORS, Contacts Push, Inbox, Webhooks)** | Platform / E2E | Deployed Railway + Netlify + PostgreSQL + Redis | Railway & Netlify deployment + Acme Corp credentials/API key | 0.5–1d |
| **P0** | **Align Socket.IO CORS with Express Netlify Preview Policy** | Realtime / Auth | `whatsapp-crm-backend/src/realtime/socket.ts`, `src/app.ts` | Shared `isOriginAllowed` helper | 0.25d |
| **P1** | **Add Partial Unique Index on `Contact(customerId, phone)` + `P2002` Retry** | Database / Contacts | `whatsapp-crm-backend/prisma/schema.prisma`, new SQL migration, `externalContacts.service.ts`, `contacts.service.ts` | Approval for forward-only DB migration | 0.5d |
| **P1** | **Verify Live External Services (Meta Cloud API, OpenAI, Razorpay, Google OAuth/Places, Go Scraper)** | Integrations / AI / Billing | `metaGraphClient.ts`, `aiAgent.service.ts`, `wallet.service.ts`, `google.service.ts` | Production API credentials & webhook callbacks | 1–2d |
| **P1** | **Remove Remaining Mock Fallback in `useWhatsAppAutomationStore.js`** (`initialPaymentReminderRules`) | Frontend / Automations | `whatsappcrm-frontend/src/store/useWhatsAppAutomationStore.js` | Backend `/payments/reminder-rules` or equivalent endpoint | 0.5d |
| **P2** | **Verify `REDIS_URL` in Production for Distributed Rate Limiting & BullMQ Workers** | Infrastructure / Queues | `whatsapp-crm-backend/src/middleware/rateLimit.ts`, `src/queues/index.ts` | Railway Redis instance | 0.25d |
| **P2** | **Remove Legacy No-Op Socket Stubs from `api.js`** | Frontend / Services | `whatsappcrm-frontend/src/services/api.js` | Confirm no active imports rely on `api.js` socket exports | 0.25d |
| **P2** | **Add Automated Frontend Tests (Vitest / Playwright)** | Testing & QA | `whatsappcrm-frontend/` | Test runner setup | 1–2d |
| **P3** | **Clean Up Unrouted Duplicate Pages & 12 Legacy Role Subdirectories** | Frontend / Cleanup | `whatsappcrm-frontend/src/routes/AppRoutes.jsx`, 19 unused `src/pages/*.jsx`, 12 legacy subdirs | Confirm no external references | 0.5d |
| **P3** | **Update Outdated `.agents/rules/00-workspace-core.md`** | Docs / Rules | `.agents/rules/00-workspace-core.md` | None | 0.1d |
