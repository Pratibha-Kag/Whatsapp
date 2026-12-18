# Project Overview — WhatsApp CRM

## 1. Architecture & Repository Structure

The workspace is a multi-tenant SaaS WhatsApp CRM organized into three main components:

| Component | Path | Technology Stack | Purpose |
| :--- | :--- | :--- | :--- |
| **Frontend SPA** | `whatsappcrm-frontend/` | React 18.2, Vite 5.0, Tailwind CSS, Zustand 5, React Router 6, TanStack Query 5, Socket.IO Client 4.8, `xlsx` | Multi-role CRM dashboard (`SUPER_ADMIN`, `CUSTOMER_ADMIN`/`ADMIN`, `AGENT`/`CUSTOMER_SUPPORT`/`SUPPORT`) + public marketing pages |
| **Backend API** | `whatsapp-crm-backend/` | Node.js >=20, Express 4.21, TypeScript 5.7, Prisma 6.19, PostgreSQL, Zod 4.6, Redis (`ioredis`), BullMQ 6.7, Socket.IO 4.8, Swagger UI | Modular monolith REST API (`/api/v1`), webhooks, background queues/workers, and real-time events |
| **Scraper Sidecar** | `google-scraper/google-maps-scraper/` | Go (`gosom/google-maps-scraper` codebase) | External Google Maps scraping service called by `google.service.ts` *(runtime execution unverified)* |

---

## 2. Frontend Architecture (`whatsappcrm-frontend/`)

- **Active Router:** Only [App.jsx](file:///c:/Users/Kiaan%20technology/Desktop/whatsapp%20crm/whatsappcrm-frontend/src/App.jsx) is mounted. `src/routes/AppRoutes.jsx` and 12 legacy role subdirectories under `src/pages/` (`admin/`, `auth/`, `automations/`, `campaigns/`, `counselor/`, `manager/`, `public/`, `service-user/`, `super-admin/`, `support/`, `team-leader/`, `team-member/`) are inactive legacy code.
- **Active Routed Pages (27 lazy-loaded routes in `App.jsx`):**
  - **Public:** `HomePage`, `ContactPage`, `PrivacyPolicy`, `RefundPolicy`, `TermsAndConditions`, `BusinessInfo`
  - **Auth:** `LoginPage`
  - **CRM Modules:** `SimpleDashboard` (renders `SuperAdminDashboard`, `CustomerAdminDashboard`, `AgentDashboard`), `SimpleLeads`, `SimpleInbox`, `Contacts`, `Customers`, `Users`, `CustomerWallet`, `SuperAdminBilling`, `Integrations`, `MetaTechPartnerOnboarding`, `LeadSources`, `ExternalSoftwareIntegrations`, `MetaAds`, `Comments`, `GoogleScraper`, `SalesAgent`, `Reports`, `Notifications`, `Settings`
- **State & API Layer:**
  - Stores: [useStore.js](file:///c:/Users/Kiaan%20technology/Desktop/whatsapp%20crm/whatsappcrm-frontend/src/store/useStore.js) plus 6 domain stores (`useWhatsAppStore.js`, `useWhatsAppAudienceStore.js`, `useWhatsAppAutomationStore.js`, `useWhatsAppCampaignStore.js`, `useWhatsAppSalesAgentStore.js`, `useWhatsAppTemplateStore.js`).
  - HTTP Client: [api.js](file:///c:/Users/Kiaan%20technology/Desktop/whatsapp%20crm/whatsappcrm-frontend/src/services/api.js) (Bearer JWT in `sessionStorage` + `HttpOnly` refresh cookie retry).
  - WebSocket Client: [socket.js](file:///c:/Users/Kiaan%20technology/Desktop/whatsapp%20crm/whatsappcrm-frontend/src/services/socket.js) (`socket.io-client`).

---

## 3. Backend Architecture (`whatsapp-crm-backend/`)

- **Entry & Routing:** [server.ts](file:///c:/Users/Kiaan%20technology/Desktop/whatsapp%20crm/whatsapp-crm-backend/src/server.ts) initializes Express ([app.ts](file:///c:/Users/Kiaan%20technology/Desktop/whatsapp%20crm/whatsapp-crm-backend/src/app.ts)), Socket.IO ([socket.ts](file:///c:/Users/Kiaan%20technology/Desktop/whatsapp%20crm/whatsapp-crm-backend/src/realtime/socket.ts)), and BullMQ queues/workers ([queues/index.ts](file:///c:/Users/Kiaan%20technology/Desktop/whatsapp%20crm/whatsapp-crm-backend/src/queues/index.ts)). All v1 endpoints mount under `/api/v1` via [routes/index.ts](file:///c:/Users/Kiaan%20technology/Desktop/whatsapp%20crm/whatsapp-crm-backend/src/routes/index.ts); Swagger UI is served at `/api/docs`.
- **24 Backend Modules (`src/modules/`):**
  - Core & Auth: `auth`, `customers`, `users`, `settings`, `notifications`
  - CRM & Inbox: `leads`, `contacts`, `external-contacts`, `conversations`, `templates`, `campaigns`, `whatsapp`
  - Operations & AI: `automations`, `appointments`, `payments`, `reports`, `ai-agent`
  - Billing & Integrations: `wallet`, `billing`, `channels`, `webhooks`, `integrations`, `ingest`, `google`

---

## 4. Database & Deployment

- **ORM & Database:** PostgreSQL via Prisma (`prisma/schema.prisma`), with 10 forward-only migrations (`0001_group1_core` through `0009_coexistence_sync_and_origin`).
- **Deployment Targets:**
  - Backend: Railway (`railway.json`, `nixpacks.toml`, `npx prisma migrate deploy && npm run start`, healthcheck `/health`).
  - Frontend: Netlify (`public/_redirects` + `netlify.toml` present).
