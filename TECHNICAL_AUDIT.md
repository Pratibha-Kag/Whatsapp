# Technical Audit Report

## 1. Security, Authentication & Tenant Isolation

- **JWT & Refresh Token Architecture ([auth.service.ts](file:///c:/Users/Kiaan%20technology/Desktop/whatsapp%20crm/whatsapp-crm-backend/src/modules/auth/auth.service.ts), [authenticateJwt.ts](file:///c:/Users/Kiaan%20technology/Desktop/whatsapp%20crm/whatsapp-crm-backend/src/middleware/authenticateJwt.ts)):**
  - Passwords hashed with **Argon2id**; access tokens are short-lived JWTs (`15m`); refresh tokens use `HttpOnly` cookies with token-family rotation and reuse detection.
  - Cross-site cookies (`Netlify` → `Railway`) rely on `NODE_ENV=production` so `buildRefreshCookieOptions` sets `SameSite=None; Secure`.
- **RBAC & Tenant Isolation ([requireRoles.ts](file:///c:/Users/Kiaan%20technology/Desktop/whatsapp%20crm/whatsapp-crm-backend/src/middleware/requireRoles.ts), [enforceTenantScope.ts](file:///c:/Users/Kiaan%20technology/Desktop/whatsapp%20crm/whatsapp-crm-backend/src/middleware/enforceTenantScope.ts)):**
  - 6 role codes map to 3 dashboard tiers (`SUPER_ADMIN`, `CUSTOMER_ADMIN`, `AGENT`).
  - Non-`SUPER_ADMIN` users are strictly scoped to `req.user.customerId`; cross-tenant `customerId` overrides return `403`.
- **External API Key Auth ([authenticateApiKey.ts](file:///c:/Users/Kiaan%20technology/Desktop/whatsapp%20crm/whatsapp-crm-backend/src/middleware/authenticateApiKey.ts), `WorkspaceApiKey`):**
  - Keys (`wcrm_live_...`) are stored as SHA-256 `keyHash` and bound to `customerId` in the DB.
- **Identified Security / Reliability Gaps:**
  1. **Socket.IO CORS Mismatch ([socket.ts](file:///c:/Users/Kiaan%20technology/Desktop/whatsapp%20crm/whatsapp-crm-backend/src/realtime/socket.ts#L22-L31)):** `app.ts` allows `https://<deploy>--whatcrmm.netlify.app` deploy previews, but `socket.ts` still checks `env.CORS_ORIGINS.includes(origin)` only.
  2. **Rate Limiter Fallback ([rateLimit.ts](file:///c:/Users/Kiaan%20technology/Desktop/whatsapp%20crm/whatsapp-crm-backend/src/middleware/rateLimit.ts)):** Falls back to per-process `memoryBuckets` if `REDIS_URL` is absent/disconnected; multi-replica deployments require Redis.

---

## 2. Backend Modules & Business Logic Findings

- **Contacts & External Contacts (`contacts/`, `external-contacts/`):**
  - `POST /api/v1/contacts` and `POST /api/v1/contacts/import` are JWT + tenant-scoped.
  - `POST /api/v1/external/contacts` accepts `{ contacts: [{ name, phone }] }` (max 500), enforces `X-API-Key`, creates contacts with `Consent_Pending`, updates existing names without overwriting consent/assignment/lead links, and logs to `ExternalSyncLog`.
  - **Concurrency Risk:** `Contact` has a non-unique `@@index([customerId, phone])` in [schema.prisma](file:///c:/Users/Kiaan%20technology/Desktop/whatsapp%20crm/whatsapp-crm-backend/prisma/schema.prisma#L490). Simultaneous requests for the same new `(customerId, phone)` could create duplicates without a DB partial unique index (`WHERE "deletedAt" IS NULL`).
- **Queues & Workers ([queues/index.ts](file:///c:/Users/Kiaan%20technology/Desktop/whatsapp%20crm/whatsapp-crm-backend/src/queues/index.ts)):**
  - BullMQ queues exist for outbound messages, campaigns, automations, Meta leadgen, Meta webhooks, Google Sheets sync, and Google Places search. Execution depends on `REDIS_URL` being configured in production.

---

## 3. Frontend Integration & Code Hygiene Findings

- **API Client ([api.js](file:///c:/Users/Kiaan%20technology/Desktop/whatsapp%20crm/whatsappcrm-frontend/src/services/api.js)):**
  - Access token is persisted in `sessionStorage` (`wcrm_access_token`), proactively refreshed when missing, and stale `localStorage` sessions are cleared on unrecoverable `401`.
  - **Dead Stubs:** `api.js` still exports no-op `socket`, `connectSocket`, `disconnectSocket` (real Socket.IO client is in [socket.js](file:///c:/Users/Kiaan%20technology/Desktop/whatsapp%20crm/whatsappcrm-frontend/src/services/socket.js)).
- **Mock / Legacy Code:**
  - `useWhatsAppAutomationStore.js` (line 250) returns `initialPaymentReminderRules` mock data even when `isApiAuthEnabled()` is `true`.
  - `src/pages/` contains 19 unrouted page files and 12 legacy subdirectories not mounted in `App.jsx`.

---

## 4. Unverified Areas (Require Live Environment Testing)

1. Live PostgreSQL + Redis + BullMQ worker execution on Railway.
2. Live Meta WhatsApp Cloud API webhook signature verification, template sync, and message delivery.
3. Live OpenAI AI Sales Agent responses, Razorpay wallet recharge webhooks, Google Sheets OAuth, and `google-scraper` Go sidecar HTTP integration.
4. Live Netlify → Railway login, `HttpOnly` refresh cookie rotation, and `POST /api/v1/external/contacts` end-to-end flow.
