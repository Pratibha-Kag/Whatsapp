import { Router } from 'express';
import { z } from 'zod';
import { DASHBOARD_TIERS } from '../../common/constants/roles';
import { UnauthorizedError } from '../../common/errors/AppError';
import { sendSuccess } from '../../common/responses/apiResponse';
import { asyncHandler } from '../../common/utils/asyncHandler';
import { getPrismaClient } from '../../config/database';
import { getEnv, type AppEnv } from '../../config/env';
import { createAuthenticateJwt } from '../../middleware/authenticateJwt';
import { enforceTenantScope } from '../../middleware/enforceTenantScope';
import { requireDashboardTiers } from '../../middleware/requireRoles';
import { createWorkspaceApiKeyDtoSchema, IngestService } from '../ingest/ingest.service';
import {
  createExternalIntegrationDtoSchema,
  createInstagramRuleDtoSchema,
  IntegrationsService,
  metaConnectPageDtoSchema,
  metaOAuthPagesDtoSchema,
  updateExternalIntegrationDtoSchema,
  updateInstagramRuleDtoSchema,
  upsertLeadSourceDtoSchema,
  upsertMetaAdsDtoSchema,
} from './integrations.service';

const uuidParamsSchema = z.object({ id: z.string().uuid() });
const sourceKeyParamsSchema = z.object({ sourceKey: z.string().trim().min(2).max(64) });

export interface CreateIntegrationsRouterOptions {
  env?: AppEnv;
  integrationsService?: IntegrationsService;
  ingestService?: IngestService;
}

function getActor(req: Parameters<Parameters<typeof asyncHandler>[0]>[0]) {
  if (!req.user) throw new UnauthorizedError();
  return {
    userId: req.user.userId,
    role: req.user.role,
    tenantCustomerId: req.tenantCustomerId ?? null,
  };
}

export function createLeadSourcesRouter(options: CreateIntegrationsRouterOptions = {}): Router {
  const env = options.env ?? getEnv();
  const service = options.integrationsService ?? new IntegrationsService(getPrismaClient, env);
  const router = Router();
  router.use(
    createAuthenticateJwt(env),
    requireDashboardTiers(DASHBOARD_TIERS.SUPER_ADMIN, DASHBOARD_TIERS.CUSTOMER_ADMIN),
    enforceTenantScope()
  );

  router.get('/', asyncHandler(async (req, res) => {
    sendSuccess(res, await service.listLeadSources(getActor(req)));
  }));
  router.post('/google-sheets/sync', asyncHandler(async (req, res) => {
    sendSuccess(res, await service.syncGoogleSheets(getActor(req)));
  }));
  router.post('/meta_ads/oauth-pages', asyncHandler(async (req, res) => {
    const dto = metaOAuthPagesDtoSchema.parse(req.body);
    sendSuccess(res, await service.discoverMetaPages(dto, getActor(req)));
  }));
  router.post('/meta_ads/connect-page', asyncHandler(async (req, res) => {
    const dto = metaConnectPageDtoSchema.parse(req.body);
    sendSuccess(res, await service.connectMetaPage(dto, getActor(req)));
  }));
  router.post('/:sourceKey/test', asyncHandler(async (req, res) => {
    const { sourceKey } = sourceKeyParamsSchema.parse(req.params);
    sendSuccess(res, await service.testLeadSourceConnection(sourceKey, getActor(req)));
  }));
  router.put('/:sourceKey', asyncHandler(async (req, res) => {
    const { sourceKey } = sourceKeyParamsSchema.parse(req.params);
    const dto = upsertLeadSourceDtoSchema.parse(req.body);
    sendSuccess(res, await service.upsertLeadSource(sourceKey, dto, getActor(req)));
  }));

  return router;
}

export function createMetaAdsRouter(options: CreateIntegrationsRouterOptions = {}): Router {
  const env = options.env ?? getEnv();
  const service = options.integrationsService ?? new IntegrationsService(getPrismaClient, env);
  const router = Router();
  router.use(
    createAuthenticateJwt(env),
    requireDashboardTiers(DASHBOARD_TIERS.SUPER_ADMIN, DASHBOARD_TIERS.CUSTOMER_ADMIN),
    enforceTenantScope()
  );

  router.get('/', asyncHandler(async (req, res) => {
    sendSuccess(res, await service.getMetaAds(getActor(req)));
  }));
  router.put('/', asyncHandler(async (req, res) => {
    const dto = upsertMetaAdsDtoSchema.parse(req.body);
    sendSuccess(res, await service.upsertMetaAds(dto, getActor(req)));
  }));

  return router;
}

export function createExternalIntegrationsRouter(
  options: CreateIntegrationsRouterOptions = {}
): Router {
  const env = options.env ?? getEnv();
  const service = options.integrationsService ?? new IntegrationsService(getPrismaClient, env);
  const ingestService = options.ingestService ?? new IngestService(getPrismaClient, env);
  const router = Router();
  router.use(
    createAuthenticateJwt(env),
    requireDashboardTiers(DASHBOARD_TIERS.SUPER_ADMIN, DASHBOARD_TIERS.CUSTOMER_ADMIN),
    enforceTenantScope()
  );

  router.get('/logs', asyncHandler(async (req, res) => {
    sendSuccess(res, await service.listExternalSyncLogs(getActor(req)));
  }));
  router.get('/api-keys', asyncHandler(async (req, res) => {
    const actor = getActor(req);
    if (!actor.tenantCustomerId) throw new UnauthorizedError('Workspace context required');
    sendSuccess(res, await ingestService.listApiKeys(actor.tenantCustomerId));
  }));
  router.post('/api-keys', asyncHandler(async (req, res) => {
    const actor = getActor(req);
    if (!actor.tenantCustomerId) throw new UnauthorizedError('Workspace context required');
    const dto = createWorkspaceApiKeyDtoSchema.parse(req.body);
    sendSuccess(res, await ingestService.createApiKey(actor.tenantCustomerId, dto), 201);
  }));
  router.delete('/api-keys/:id', asyncHandler(async (req, res) => {
    const actor = getActor(req);
    if (!actor.tenantCustomerId) throw new UnauthorizedError('Workspace context required');
    const { id } = uuidParamsSchema.parse(req.params);
    sendSuccess(res, await ingestService.revokeApiKey(actor.tenantCustomerId, id));
  }));

  router.get('/', asyncHandler(async (req, res) => {
    sendSuccess(res, await service.listExternalIntegrations(getActor(req)));
  }));
  router.post('/', asyncHandler(async (req, res) => {
    const dto = createExternalIntegrationDtoSchema.parse(req.body);
    sendSuccess(res, await service.createExternalIntegration(dto, getActor(req)), 201);
  }));
  router.patch('/:id', asyncHandler(async (req, res) => {
    const { id } = uuidParamsSchema.parse(req.params);
    const dto = updateExternalIntegrationDtoSchema.parse(req.body);
    sendSuccess(res, await service.updateExternalIntegration(id, dto, getActor(req)));
  }));
  router.delete('/:id', asyncHandler(async (req, res) => {
    const { id } = uuidParamsSchema.parse(req.params);
    await service.deleteExternalIntegration(id, getActor(req));
    sendSuccess(res, { deleted: true });
  }));
  router.post('/:id/sync', asyncHandler(async (req, res) => {
    const { id } = uuidParamsSchema.parse(req.params);
    sendSuccess(res, await service.triggerExternalSync(id, getActor(req)), 201);
  }));
  router.post('/:id/test', asyncHandler(async (req, res) => {
    const { id } = uuidParamsSchema.parse(req.params);
    sendSuccess(res, await service.testExternalIntegration(id, getActor(req)));
  }));

  return router;
}

export function createInstagramRouter(options: CreateIntegrationsRouterOptions = {}): Router {
  const env = options.env ?? getEnv();
  const service = options.integrationsService ?? new IntegrationsService(getPrismaClient, env);
  const router = Router();
  router.use(
    createAuthenticateJwt(env),
    requireDashboardTiers(DASHBOARD_TIERS.SUPER_ADMIN, DASHBOARD_TIERS.CUSTOMER_ADMIN),
    enforceTenantScope()
  );

  router.get('/comment-rules', asyncHandler(async (req, res) => {
    sendSuccess(res, await service.listInstagramRules(getActor(req)));
  }));
  router.post('/comment-rules', asyncHandler(async (req, res) => {
    const dto = createInstagramRuleDtoSchema.parse(req.body);
    sendSuccess(res, await service.createInstagramRule(dto, getActor(req)), 201);
  }));
  router.patch('/comment-rules/:id', asyncHandler(async (req, res) => {
    const { id } = uuidParamsSchema.parse(req.params);
    const dto = updateInstagramRuleDtoSchema.parse(req.body);
    sendSuccess(res, await service.updateInstagramRule(id, dto, getActor(req)));
  }));
  router.delete('/comment-rules/:id', asyncHandler(async (req, res) => {
    const { id } = uuidParamsSchema.parse(req.params);
    await service.deleteInstagramRule(id, getActor(req));
    sendSuccess(res, { deleted: true });
  }));
  router.get('/logs', asyncHandler(async (req, res) => {
    sendSuccess(res, await service.listInstagramLogs(getActor(req)));
  }));

  return router;
}
