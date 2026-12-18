# F7 – AI Agent Read-Only Audit Report

> **Audit Scope:** Strictly read-only inspection of frontend (`whatsappcrm-frontend/`), backend (`whatsapp-crm-backend/`), and Prisma schema (`schema.prisma`) against client requirements `AI-1` to `AI-5`. No source code, UI, environment variables, or database schemas were modified, and no external AI API calls were made.  
> **Environment Condition:** AI provider credentials (`OPENAI_API_KEY`) are currently removed/disabled; missing live AI responses are expected and not treated as defects.

---

## 1. Executive Summary

- **Overall Readiness:** The project has a working **OpenAI (`chatgpt`) foundation** (`AiAgentConfig`, `AiKnowledgeItem` text CRUD, `AiActivityLog`, monthly spend cap check, `/ai-agent/test` console, and inbound WhatsApp hook wiring), but **significant gaps** remain across all 5 client requirements (`AI-1` to `AI-5`).
- **Key Gaps:**
  - **AI-1:** No Moonshot/Kimi provider, no tenant-level API key encryption/storage (despite `providerApiKey` in DTO), and `autoFallbackEnabled`/`fallbackProvider` are stored in DB but never executed.
  - **AI-2:** No PDF file upload/extraction or Website URL crawling/ingestion; KB is plain-text CRUD (`faq`, `document`, `product`, `policy`).
  - **AI-3:** Zero AI tool/function calling (`AppointmentsService`, `PaymentsService`, `LeadsService` are not wired into `AiAgentService` or `OpenAiProvider`).
  - **AI-4:** `Conversation.aiPaused` is checked on inbound messages and can be toggled manually from Inbox, but automatic handover (customer request, low confidence, complaints, 2 failed turns) is **not implemented**.
  - **AI-5:** `/ai-agent/test` and `tokenCostUsd` logging exist, but prompt-injection isolation, medical safety guardrails, per-chat transcript/token breakdown, and multilingual/accuracy test suites are missing.

---

## 2. Frontend Screen Inventory

| UI Feature / Screen | File Path | Classification | Notes |
| :--- | :--- | :--- | :--- |
| **AI Agent Dashboard & Master Toggle** | [SalesAgent.jsx](file:///c:/Users/Kiaan%20technology/Desktop/whatsapp%20crm/whatsappcrm-frontend/src/pages/SalesAgent.jsx) | **1. Fully connected to backend** | `GET /api/v1/ai-agent`, `PUT /api/v1/ai-agent` (`agentEnabled`) via `useWhatsAppSalesAgentStore.js` |
| **OpenAI Provider & Model Selection** | [ProviderConfigModal.jsx](file:///c:/Users/Kiaan%20technology/Desktop/whatsapp%20crm/whatsappcrm-frontend/src/components/whatsapp/sales-agent/ProviderConfigModal.jsx) | **1. Fully connected to backend** | `selectedProvider: 'chatgpt'`, `settings.model` |
| **Moonshot / Kimi Provider Option** | [ProviderConfigModal.jsx](file:///c:/Users/Kiaan%20technology/Desktop/whatsapp%20crm/whatsappcrm-frontend/src/components/whatsapp/sales-agent/ProviderConfigModal.jsx#L220) | **3. Static/demo/mock UI** | Wrapped in `!apiMode` (demo mode only) |
| **Auto-Failover (GPT ↔ Kimi) & Disclosures** | [SalesAgent.jsx](file:///c:/Users/Kiaan%20technology/Desktop/whatsapp%20crm/whatsappcrm-frontend/src/pages/SalesAgent.jsx#L278-L316) | **3. Static/demo/mock UI** | Wrapped in `!apiMode` (demo mode only) |
| **API Credential Configuration Screen** | — | **5. UI missing** | No UI input for tenant `providerApiKey` in `ProviderConfigModal.jsx` |
| **Knowledge Base / FAQ Text CRUD** | [SalesAgent.jsx](file:///c:/Users/Kiaan%20technology/Desktop/whatsapp%20crm/whatsappcrm-frontend/src/pages/SalesAgent.jsx#L451-L520) | **1. Fully connected to backend** | `POST /ai-agent/knowledge`, `DELETE /ai-agent/knowledge/:id` (`faq`, `product`, `policy`, `document`) |
| **PDF Upload UI & Website URL Ingestion** | [SalesAgent.jsx](file:///c:/Users/Kiaan%20technology/Desktop/whatsapp%20crm/whatsappcrm-frontend/src/pages/SalesAgent.jsx#L331-L334) | **3. Static/demo/mock UI** / **5. UI missing** | `PDF`/`URL` dropdown options only appear in `!apiMode` as plain text; no file upload or crawler UI |
| **AI Instructions & Reply Tone** | [SalesAgent.jsx](file:///c:/Users/Kiaan%20technology/Desktop/whatsapp%20crm/whatsappcrm-frontend/src/pages/SalesAgent.jsx#L425-L449) | **1. Fully connected to backend** | Saves `systemInstructions` via `PUT /api/v1/ai-agent` |
| **AI Test Console** | [SalesAgent.jsx](file:///c:/Users/Kiaan%20technology/Desktop/whatsapp%20crm/whatsappcrm-frontend/src/pages/SalesAgent.jsx), [useWhatsAppSalesAgentStore.js](file:///c:/Users/Kiaan%20technology/Desktop/whatsapp%20crm/whatsappcrm-frontend/src/store/useWhatsAppSalesAgentStore.js#L421) | **4. UI exists but API is intentionally disabled** | Calls `POST /api/v1/ai-agent/test` (currently returns missing API key error because credentials are removed) |
| **Monthly Spending Limit (`monthlySpendCapUsd`)** | [SalesAgent.jsx](file:///c:/Users/Kiaan%20technology/Desktop/whatsapp%20crm/whatsappcrm-frontend/src/pages/SalesAgent.jsx#L400-L420) | **1. Fully connected to backend** | Persists via `PUT /api/v1/ai-agent` |
| **Token Usage / Cost & Activity Logs** | [SalesAgent.jsx](file:///c:/Users/Kiaan%20technology/Desktop/whatsapp%20crm/whatsappcrm-frontend/src/pages/SalesAgent.jsx), [ActivityDetailModal.jsx](file:///c:/Users/Kiaan%20technology/Desktop/whatsapp%20crm/whatsappcrm-frontend/src/components/whatsapp/sales-agent/ActivityDetailModal.jsx) | **2. UI implemented but backend integration incomplete** | `GET /api/v1/ai-agent/logs` returns `tokenCostUsd`, but per-chat transcripts & detailed token breakdown are missing |
| **Conversation AI Pause / Handover Toggle** | [SimpleInbox.jsx](file:///c:/Users/Kiaan%20technology/Desktop/whatsapp%20crm/whatsappcrm-frontend/src/pages/SimpleInbox.jsx#L71) | **1. Fully connected to backend** | Calls `toggleAiHandover` (`aiPaused` on `Conversation`) |
| **Image Recognition Tab** | [AgentSettingsModal.jsx](file:///c:/Users/Kiaan%20technology/Desktop/whatsapp%20crm/whatsappcrm-frontend/src/components/whatsapp/sales-agent/AgentSettingsModal.jsx#L314-L320) | **3. Static/demo/mock UI** | Explicitly labeled *"Simulated Capability"* |

---

## 3. Backend Implementation Inventory

- **Routes ([aiAgent.routes.ts](file:///c:/Users/Kiaan%20technology/Desktop/whatsapp%20crm/whatsapp-crm-backend/src/modules/ai-agent/aiAgent.routes.ts)):**
  - `GET /api/v1/ai-agent`, `PUT /api/v1/ai-agent`, `POST /api/v1/ai-agent/knowledge`, `DELETE /api/v1/ai-agent/knowledge/:id`, `GET /api/v1/ai-agent/logs`, `POST /api/v1/ai-agent/test`.
  - Protected by `authenticateJwt`, `requireDashboardTiers(SUPER_ADMIN, CUSTOMER_ADMIN)`, `enforceTenantScope()`.
- **Providers (`src/modules/ai-agent/providers/`):**
  - [aiProvider.interface.ts](file:///c:/Users/Kiaan%20technology/Desktop/whatsapp%20crm/whatsapp-crm-backend/src/modules/ai-agent/providers/aiProvider.interface.ts): Defines `AiProviderId = 'chatgpt' | 'gemini' | 'claude'` (no `moonshot`/`kimi`).
  - [aiProvider.registry.ts](file:///c:/Users/Kiaan%20technology/Desktop/whatsapp%20crm/whatsapp-crm-backend/src/modules/ai-agent/providers/aiProvider.registry.ts): Registers **only** `OpenAiProvider` (`chatgpt`).
  - [openAi.provider.ts](file:///c:/Users/Kiaan%20technology/Desktop/whatsapp%20crm/whatsapp-crm-backend/src/modules/ai-agent/providers/openAi.provider.ts): Calls `https://api.openai.com/v1/chat/completions` (no `tools` / function-calling payload).
- **Service ([aiAgent.service.ts](file:///c:/Users/Kiaan%20technology/Desktop/whatsapp%20crm/whatsapp-crm-backend/src/modules/ai-agent/aiAgent.service.ts)):**
  - **Implemented:** Workspace config CRUD, KB text CRUD, monthly spend cap aggregation (`AiActivityLog.tokenCostUsd`), prompt assembly (last 8 non-internal messages + up to 25 KB items), `testPrompt`, `handleInboundWhatsAppMessage` (skips if `aiPaused || optedOut`, sends via `WhatsAppDispatchService`).
  - **Disconnected / Placeholder:**
    - `upsertAiAgentDtoSchema` accepts `providerApiKey`, but `upsertConfig` **never** encrypts or saves it to `providerCredentialsEncrypted`.
    - `resolveGlobalProviderApiKey` reads `env.OPENAI_API_KEY` only; ignores `providerCredentialsEncrypted`.
    - `autoFallbackEnabled` and `fallbackProvider` are saved, **never** executed on error/outage.
    - **No** PDF/website ingestion, **no** tool calling (`AppointmentsService`, `PaymentsService`, `LeadsService` not connected), **no** automatic handover logic (never sets `Conversation.aiPaused = true`), **no** prompt-injection sanitization or medical safety guardrail.

---

## 4. Database Readiness ([schema.prisma](file:///c:/Users/Kiaan%20technology/Desktop/whatsapp%20crm/whatsapp-crm-backend/prisma/schema.prisma))

| Model | Existing Fields | Missing Fields / Gaps for `AI-1`–`AI-5` |
| :--- | :--- | :--- |
| **`AiAgentConfig`** (`L906-921`) | `customerId`, `agentEnabled`, `automationEnabled`, `selectedProvider`, `autoFallbackEnabled`, `fallbackProvider`, `monthlySpendCapUsd`, `providerCredentialsEncrypted`, `systemInstructions`, `settings` | Schema is **ready** (`providerCredentialsEncrypted` `Json?` and `settings` `Json?` can store encrypted OpenAI/Moonshot keys, model, handover rules). |
| **`AiKnowledgeItem`** (`L923-936`) | `customerId`, `type`, `title`, `content`, `deletedAt` | Missing `sourceUrl` (`String?`), `fileName`/`mimeType` (`String?`), `lastSyncedAt` (`DateTime?`), or chunking/embedding metadata if RAG is used. |
| **`AiActivityLog`** (`L938-952`) | `customerId`, `conversationId`, `provider`, `activityType`, `details`, `status`, `tokenCostUsd`, `createdAt` | Missing structured `promptTokens` (`Int?`), `completionTokens` (`Int?`), `confidence` (`Decimal?`), `handoverTriggered` (`Boolean?`), and relation to `Conversation` (currently `conversationId` has no `@relation`). |
| **`Conversation`** (`L554-580`) | `aiPaused` (`Boolean @default(false)`), `optedOut`, `assignedTo`, `leadId` | Missing `aiFailedTurns` (`Int @default(0)`), `aiHandoverReason` (`String?`), `aiHandoverAt` (`DateTime?`) for tracking 2-failed-turns handover state. |

---

## 5. `AI-1` to `AI-5` Requirement Mapping

| ID | Requirement | Existing Frontend | Existing Backend | DB Readiness | Missing Functionality | API Dependency | UI Changes Required | Complexity |
| :---: | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :---: |
| **AI-1** | Provider-neutral OpenAI/Moonshot, tenant selection & fallback | OpenAI selector (`ProviderConfigModal`); Kimi & failover hidden in `!apiMode` | `AiProviderRegistry` + `OpenAiProvider` only | **Ready** (`AiAgentConfig`) | Moonshot/Kimi provider, tenant key encryption/decryption, runtime fallback on outage | OpenAI & Moonshot API keys | Expose Moonshot/Kimi, fallback toggle, and tenant API key input in API mode | **Medium** |
| **AI-2** | FAQ, PDF & website knowledge base | FAQ/Product/Policy text CRUD (`SalesAgent.jsx`); PDF/URL demo-only | Text-only `AiKnowledgeItem` CRUD | **Partial** (needs metadata/URL fields or `settings` JSON) | PDF upload + text extraction, website URL fetch/clean, prompt-injection isolation | None (file parser + HTTP fetch) | Add PDF file uploader & Website URL sync controls in API mode | **Medium–High** |
| **AI-3** | Tools: availability, booking/reschedule, dues, lead capture | None | None | **Ready** (`Appointment`, `PaymentInvoice`, `Lead` exist) | OpenAI/Moonshot function-calling loop wired to `AppointmentsService`, `PaymentsService`, `LeadsService` | OpenAI/Moonshot tool-calling | Optional tool-call activity badges in logs | **High** |
| **AI-4** | Handover on request, low confidence, complaint, or 2 failed turns | Manual `toggleAiHandover` in `SimpleInbox.jsx` | Checks `payload.aiPaused` only | **Partial** (needs `aiFailedTurns` / reason or `Conversation` metadata) | Intent/complaint/confidence detection, 2-failed-turn counter, auto-setting `aiPaused = true` + agent notification | OpenAI/Moonshot | Display handover reason & "Release AI" indicator in Inbox | **Medium** |
| **AI-5** | Test console, transcripts, token cost/chat, monthly cap, injection/medical safety, accuracy testing | Test console, monthly cap, basic logs | `/ai-agent/test`, `monthlySpendCapUsd` check, `tokenCostUsd` log | **Partial** (`AiActivityLog` lacks token/transcript fields) | Prompt-injection guardrails, medical refusal policy, per-chat token/transcript view, 100-query accuracy test harness | OpenAI/Moonshot | Show per-chat token/cost & transcript viewer in `SalesAgent.jsx` | **Medium** |

---

## 6. Existing Mock / Demo Functionality
- `SalesAgent.jsx`: `!apiMode` top row (`Auto-Failover GPT ↔ Kimi`, `Disclosure Banner`, `PDF`/`URL` dropdown options) and simulated metrics (`18 + repliesCount`).
- `ProviderConfigModal.jsx`: Moonshot Kimi option (`selectedProviderId === 'kimi'`) is disabled/hidden behind `!apiMode`.
- `AgentSettingsModal.jsx`: Tab 4 *"Image Recognition (Simulated Capability)"* is static/mock UI.
- `useWhatsAppSalesAgentStore.js`: Retains `localStorage` + `mockWhatsAppSalesAgent` fallback when `isApiAuthEnabled()` is `false`.

## 7. API-Disabled Components
- `POST /api/v1/ai-agent/test` & `SalesAgent.jsx` Test Console: Backend code is wired, but returns `400 OpenAI API key is not configured` because `OPENAI_API_KEY` is intentionally removed.
- `AiAgentService.handleInboundWhatsAppMessage`: Skips auto-reply (`AI_API_KEY_NOT_CONFIGURED`) and logs `AutoReplySkipped` to `AiActivityLog`.

## 8. Missing Functionality
1. Moonshot/Kimi provider (`https://api.moonshot.ai/v1/chat/completions`) and automatic fallback execution (`autoFallbackEnabled` + `fallbackProvider`).
2. Tenant-level API key encryption (`encryptSecret` / `decryptSecret` on `AiAgentConfig.providerCredentialsEncrypted`).
3. PDF upload & text extraction + Website URL ingestion.
4. AI Tool/Function Calling (`check_slots`, `book_appointment`, `reschedule_appointment`, `get_dues`, `capture_lead`).
5. Automatic Human Handover engine (request, low confidence, complaint, 2 failed turns -> `Conversation.aiPaused = true` + notification).
6. Prompt-injection delimiter/sanitization & medical-advice refusal guardrails.
7. Per-conversation token cost / transcript aggregation & 100-query multilingual evaluation harness.

## 9. Dependencies & Blockers
- **API Credentials:** Live verification of `AI-1`, `AI-3`, `AI-4`, and `AI-5` (100-query Hindi/regional accuracy test) is blocked until OpenAI and/or Moonshot/Kimi API keys are provisioned.
- **Database Migration Approval:** Adding `aiFailedTurns` / `aiHandoverReason` on `Conversation`, `sourceUrl`/`fileName` on `AiKnowledgeItem`, and `promptTokens`/`completionTokens` on `AiActivityLog` requires an approved forward-only Prisma migration.
- **PDF Parsing Package:** Extracting text from uploaded PDFs requires adding a dependency (e.g., `pdf-parse`) in `whatsapp-crm-backend/package.json`.

## 10. Recommended Implementation Sequence
1. **Phase 1 (Schema & Core Provider Layer — `AI-1`):** Approve Prisma migration for `Conversation` handover state + `AiKnowledgeItem`/`AiActivityLog` fields; implement `MoonshotProvider`, tenant key encryption (`providerCredentialsEncrypted`), and automatic `fallbackProvider` execution.
2. **Phase 2 (Knowledge Ingestion & Safety — `AI-2`, `AI-5`):** Add PDF upload/extraction, SSRF-safe website URL ingestion, prompt-injection isolation, medical safety system guardrails, and per-chat token/transcript API.
3. **Phase 3 (Tool Calling & Auto-Handover — `AI-3`, `AI-4`):** Implement tool-calling bridge to `AppointmentsService`, `PaymentsService`, and `LeadsService` (with confirmation before booking/rescheduling), plus 2-failed-turn/confidence/complaint handover setting `aiPaused = true`.
4. **Phase 4 (Frontend Parity & Live QA):** Expose Moonshot, fallback, tenant API key input, PDF/URL ingestion, and Inbox handover release controls in `SalesAgent.jsx` & `SimpleInbox.jsx`; run 100-query multilingual evaluation once API keys are restored.
