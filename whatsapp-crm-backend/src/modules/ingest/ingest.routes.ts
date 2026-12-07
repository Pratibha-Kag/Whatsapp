import { Router } from 'express';
import { z } from 'zod';
import { sendSuccess } from '../../common/responses/apiResponse';
import { asyncHandler } from '../../common/utils/asyncHandler';
import { getPrismaClient } from '../../config/database';
import { getEnv, type AppEnv } from '../../config/env';
import {
  googleAdsLeadWebhookDtoSchema,
  inboundEventDtoSchema,
  IngestService,
} from './ingest.service';

const customerIdParamsSchema = z.object({
  customerId: z.string().uuid('Valid customerId is required'),
});

export interface CreateIngestRouterOptions {
  env?: AppEnv;
  ingestService?: IngestService;
}

export function createIngestRouter(options: CreateIngestRouterOptions = {}): Router {
  const env = options.env ?? getEnv();
  const service = options.ingestService ?? new IngestService(getPrismaClient, env);
  const router = Router();

  // Client Existing Software Inbound REST API & Webhook
  router.post(
    '/events',
    asyncHandler(async (req, res) => {
      const headerKey = req.get('x-api-key');
      const authHeader = req.get('authorization');
      const bearerKey = authHeader?.startsWith('Bearer ')
        ? authHeader.slice(7).trim()
        : undefined;

      const apiKey = await service.authenticateApiKey(headerKey || bearerKey);
      const dto = inboundEventDtoSchema.parse(req.body);
      const result = await service.processInboundEvent({
        customerId: apiKey.customerId,
        integrationId: apiKey.integrationId,
        dto,
      });

      sendSuccess(res, result, result.duplicate ? 200 : 201);
    })
  );

  // Separate Google Ads Lead Form Webhook
  router.post(
    '/google-ads/:customerId',
    asyncHandler(async (req, res) => {
      const { customerId } = customerIdParamsSchema.parse(req.params);
      const payload = googleAdsLeadWebhookDtoSchema.parse(req.body);
      const result = await service.ingestGoogleAdsWebhook(customerId, payload);
      sendSuccess(res, result, 201);
    })
  );

  return router;
}

