import http from 'node:http';
import { createApp } from './app';
import { MetaGraphClient } from './common/services/metaGraphClient';
import { decryptSecret } from './common/utils/crypto';
import { disconnectDatabase, getPrismaClient } from './config/database';
import { getEnv } from './config/env';
import { createLogger } from './config/logger';
import { disconnectRedis } from './config/redis';
import { AiAgentService } from './modules/ai-agent/aiAgent.service';
import { AppointmentsService } from './modules/appointments/appointments.service';
import { AutomationsService } from './modules/automations/automations.service';
import { CampaignsService } from './modules/campaigns/campaigns.service';
import { IngestService, normalizePhoneE164 } from './modules/ingest/ingest.service';
import { IntegrationsService } from './modules/integrations/integrations.service';
import { PaymentsService } from './modules/payments/payments.service';
import { WalletService } from './modules/wallet/wallet.service';
import { WebhooksService } from './modules/webhooks/webhooks.service';
import { WhatsAppDispatchService } from './modules/whatsapp/whatsappDispatch.service';
import {
  initQueuesAndWorkers,
  registerQueueHandlers,
  shutdownQueues,
} from './queues';
import { closeSocketServer, initSocketServer } from './realtime/socket';

const env = getEnv();
const logger = createLogger(env);

const metaClient = new MetaGraphClient(env);
const walletService = new WalletService(getPrismaClient, env);
const whatsappDispatch = new WhatsAppDispatchService(
  getPrismaClient,
  env,
  metaClient,
  walletService
);
const aiAgentService = new AiAgentService(
  getPrismaClient,
  env,
  undefined,
  whatsappDispatch
);
const automationsService = new AutomationsService(getPrismaClient, whatsappDispatch);
const campaignsService = new CampaignsService(getPrismaClient, whatsappDispatch);
const appointmentsService = new AppointmentsService(getPrismaClient, automationsService);
const paymentsService = new PaymentsService(getPrismaClient, automationsService);
const integrationsService = new IntegrationsService(
  getPrismaClient,
  env,
  fetch,
  automationsService
);
const ingestService = new IngestService(getPrismaClient, env, automationsService);
const webhooksService = new WebhooksService(getPrismaClient, env);

webhooksService.setInboundMessageHandler(async (payload) => {
  await aiAgentService.handleInboundWhatsAppMessage(payload);
});

webhooksService.setMetaLeadGenHandler(async (leadGen) => {
  const prisma = getPrismaClient();
  const metaSources = await prisma.leadSource.findMany({
    where: { sourceKey: 'meta_ads', enabled: true },
  });

  let targetCustomerId: string | null = null;
  let accessToken: string | null = null;

  for (const src of metaSources) {
    let creds: { accessToken?: string; pageId?: string } = {};
    if (src.credentialsEncrypted && typeof src.credentialsEncrypted === 'object') {
      const cipher = (src.credentialsEncrypted as { encrypted?: unknown }).encrypted;
      if (typeof cipher === 'string' && cipher) {
        try {
          creds = JSON.parse(decryptSecret(cipher, env)) as {
            accessToken?: string;
            pageId?: string;
          };
        } catch {
          creds = {};
        }
      }
    }
    const mapping =
      src.fieldMapping && typeof src.fieldMapping === 'object'
        ? (src.fieldMapping as { pageId?: string })
        : {};
    const configuredPageId = creds.pageId || mapping.pageId;
    if (!leadGen.pageId || !configuredPageId || configuredPageId === leadGen.pageId) {
      targetCustomerId = src.customerId;
      accessToken = creds.accessToken || null;
      break;
    }
  }

  if (!targetCustomerId) return;
  if (!accessToken) {
    const creds = await whatsappDispatch.resolveWorkspaceCredentials(targetCustomerId);
    accessToken = creds?.accessToken || null;
  }
  if (!accessToken) return;

  const details = await metaClient.fetchMetaLeadGenDetails({
    leadgenId: leadGen.leadgenId,
    accessToken,
  });

  const fieldMap = new Map<string, string>();
  for (const item of details.field_data ?? []) {
    if (item.name && item.values?.[0]) {
      fieldMap.set(item.name.toLowerCase(), item.values[0]);
    }
  }

  const rawPhone =
    fieldMap.get('phone_number') || fieldMap.get('phone') || fieldMap.get('mobile') || '';
  const phone = normalizePhoneE164(rawPhone);
  if (!phone) return;

  const name =
    fieldMap.get('full_name') || fieldMap.get('name') || 'Meta Lead Ads Prospect';
  const email = fieldMap.get('email') || null;

  await ingestService.processInboundEvent({
    customerId: targetCustomerId,
    dto: {
      externalEventId: `meta_leadgen_${leadGen.leadgenId}`,
      eventType: 'lead.created',
      data: { name, phone, email, source: 'Meta Ads' },
    },
  });
});

registerQueueHandlers({
  onMessageJob: async (data) => {
    await whatsappDispatch.dispatchQueuedMessage(data.messageId);
  },
  onCampaignJob: async (data) => {
    await campaignsService.processCampaignDispatch(data.campaignId);
  },
  onAutomationJob: async (data) => {
    await automationsService.runAutomationJob(data);
  },
});

const app = createApp({
  env,
  walletService,
  webhooksService,
  aiAgentService,
  automationsService,
  campaignsService,
  appointmentsService,
  paymentsService,
  integrationsService,
  ingestService,
});

const server = http.createServer(app);

initSocketServer(server, env, logger);
initQueuesAndWorkers(env, logger);

const schedulerTimer = setInterval(() => {
  campaignsService.runDueScheduledCampaigns().catch((err) => {
    logger.warn({ err }, 'Scheduled campaign poller error');
  });
  automationsService.processDueScheduledJobs().catch((err) => {
    logger.warn({ err }, 'Scheduled automation poller error');
  });
}, 60_000);
schedulerTimer.unref();

server.listen(env.PORT, () => {
  logger.info(
    { port: env.PORT, apiPrefix: env.API_PREFIX, nodeEnv: env.NODE_ENV },
    `WhatsApp CRM backend listening on http://localhost:${env.PORT}`
  );
});

function shutdown(signal: string) {
  logger.info({ signal }, 'Shutting down HTTP server gracefully');
  clearInterval(schedulerTimer);
  server.close(async (err) => {
    try {
      await Promise.allSettled([
        closeSocketServer(),
        shutdownQueues(),
        disconnectRedis(),
        disconnectDatabase(),
      ]);
    } catch (dbErr) {
      logger.error({ err: dbErr }, 'Error disconnecting services during shutdown');
    }
    if (err) {
      logger.error({ err }, 'Error during HTTP server shutdown');
      process.exit(1);
    }
    process.exit(0);
  });
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
