import { Queue, Worker, type Job } from 'bullmq';
import type { Logger } from 'pino';
import type { AppEnv } from '../config/env';
import { getRedisClient } from '../config/redis';

export interface OutboundMessageJobData {
  customerId: string;
  conversationId: string;
  messageId: string;
  channel: string;
}

export interface CampaignDispatchJobData {
  customerId: string;
  campaignId: string;
}

export interface AutomationRunJobData {
  customerId: string;
  automationId: string;
  recipientPhone: string;
  recipientName: string;
  scheduledJobId?: string;
  variables?: Record<string, string>;
}

export interface QueueHandlers {
  onMessageJob?: (data: OutboundMessageJobData) => Promise<void>;
  onCampaignJob?: (data: CampaignDispatchJobData) => Promise<void>;
  onAutomationJob?: (data: AutomationRunJobData) => Promise<void>;
}

let messageQueue: Queue<OutboundMessageJobData> | null = null;
let campaignQueue: Queue<CampaignDispatchJobData> | null = null;
let automationQueue: Queue<AutomationRunJobData> | null = null;
const activeWorkers: Worker[] = [];
let registeredHandlers: QueueHandlers = {};
let queueLogger: Logger | null = null;

export function registerQueueHandlers(handlers: QueueHandlers): void {
  registeredHandlers = { ...registeredHandlers, ...handlers };
}

export function clearQueueHandlers(): void {
  registeredHandlers = {};
}

export function initQueuesAndWorkers(env: AppEnv, logger: Logger): boolean {
  queueLogger = logger;

  if (!env.REDIS_URL) {
    logger.info('REDIS_URL not set; BullMQ queues disabled (using in-process async job runner)');
    return false;
  }

  const connection = getRedisClient(env);
  if (!connection) return false;

  const bullConnection = connection as unknown as import('bullmq').ConnectionOptions;

  messageQueue = new Queue<OutboundMessageJobData>('message-outbound', {
    connection: bullConnection,
    defaultJobOptions: { attempts: 3, backoff: { type: 'exponential', delay: 2000 }, removeOnComplete: 100 },
  });

  campaignQueue = new Queue<CampaignDispatchJobData>('campaign-dispatch', {
    connection: bullConnection,
    defaultJobOptions: { attempts: 3, backoff: { type: 'exponential', delay: 3000 }, removeOnComplete: 100 },
  });

  automationQueue = new Queue<AutomationRunJobData>('automation-runner', {
    connection: bullConnection,
    defaultJobOptions: { attempts: 3, backoff: { type: 'exponential', delay: 2000 }, removeOnComplete: 100 },
  });

  const msgWorker = new Worker<OutboundMessageJobData>(
    'message-outbound',
    async (job: Job<OutboundMessageJobData>) => {
      if (registeredHandlers.onMessageJob) {
        await registeredHandlers.onMessageJob(job.data);
      } else {
        logger.debug({ jobId: job.id, data: job.data }, 'Processed outbound message job (no handler registered)');
      }
    },
    { connection: bullConnection }
  );

  const campWorker = new Worker<CampaignDispatchJobData>(
    'campaign-dispatch',
    async (job: Job<CampaignDispatchJobData>) => {
      if (registeredHandlers.onCampaignJob) {
        await registeredHandlers.onCampaignJob(job.data);
      } else {
        logger.debug({ jobId: job.id, data: job.data }, 'Processed campaign dispatch job (no handler registered)');
      }
    },
    { connection: bullConnection }
  );

  const autoWorker = new Worker<AutomationRunJobData>(
    'automation-runner',
    async (job: Job<AutomationRunJobData>) => {
      if (registeredHandlers.onAutomationJob) {
        await registeredHandlers.onAutomationJob(job.data);
      } else {
        logger.debug({ jobId: job.id, data: job.data }, 'Processed automation runner job (no handler registered)');
      }
    },
    { connection: bullConnection }
  );

  [msgWorker, campWorker, autoWorker].forEach((w) => {
    w.on('error', (err) => logger.warn({ err }, 'BullMQ worker warning'));
    activeWorkers.push(w);
  });

  logger.info('BullMQ queues and workers initialized');
  return true;
}

export async function enqueueMessageJob(data: OutboundMessageJobData): Promise<{ queued: boolean }> {
  if (messageQueue) {
    await messageQueue.add('send-outbound', data);
    return { queued: true };
  }
  if (registeredHandlers.onMessageJob) {
    const handler = registeredHandlers.onMessageJob;
    setImmediate(() => {
      handler(data).catch((err) => {
        queueLogger?.error({ err, data }, 'In-process message job failed');
      });
    });
  }
  return { queued: false };
}

export async function enqueueCampaignJob(data: CampaignDispatchJobData): Promise<{ queued: boolean }> {
  if (campaignQueue) {
    await campaignQueue.add('dispatch-campaign', data);
    return { queued: true };
  }
  if (registeredHandlers.onCampaignJob) {
    const handler = registeredHandlers.onCampaignJob;
    setImmediate(() => {
      handler(data).catch((err) => {
        queueLogger?.error({ err, data }, 'In-process campaign job failed');
      });
    });
  }
  return { queued: false };
}

export async function enqueueAutomationJob(data: AutomationRunJobData): Promise<{ queued: boolean }> {
  if (automationQueue) {
    await automationQueue.add('run-automation', data);
    return { queued: true };
  }
  if (registeredHandlers.onAutomationJob) {
    const handler = registeredHandlers.onAutomationJob;
    setImmediate(() => {
      handler(data).catch((err) => {
        queueLogger?.error({ err, data }, 'In-process automation job failed');
      });
    });
  }
  return { queued: false };
}

export async function shutdownQueues(): Promise<void> {
  await Promise.allSettled([
    ...activeWorkers.map((w) => w.close()),
    messageQueue?.close(),
    campaignQueue?.close(),
    automationQueue?.close(),
  ]);
  activeWorkers.length = 0;
  messageQueue = null;
  campaignQueue = null;
  automationQueue = null;
  queueLogger = null;
}
