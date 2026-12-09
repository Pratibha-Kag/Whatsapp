import type { Prisma, PrismaClient } from '@prisma/client';
import { z } from 'zod';
import { ACTIVE_ROLES, type ActiveRole } from '../../common/constants/roles';
import { BadRequestError, NotFoundError } from '../../common/errors/AppError';
import { MetaGraphClient } from '../../common/services/metaGraphClient';
import { decryptSecret, encryptSecret } from '../../common/utils/crypto';
import { getPrismaClient } from '../../config/database';
import { getEnv, type AppEnv } from '../../config/env';
import type { AutomationsService } from '../automations/automations.service';
import { normalizePhoneE164 } from '../ingest/ingest.service';
import { upsertSharedLeadSafe } from '../leads/sharedLead.utils';
import { realtimeEmitter } from '../../realtime/socket';

export const upsertLeadSourceDtoSchema = z
  .object({
    name: z.string().trim().min(2).max(128).optional(),
    connected: z.boolean().optional(),
    enabled: z.boolean().optional(),
    credentials: z.record(z.string(), z.unknown()).optional(),
    fieldMapping: z.record(z.string(), z.unknown()).nullable().optional(),
  })
  .strict();

export const upsertMetaAdsDtoSchema = z
  .object({
    connected: z.boolean().optional(),
    adAccountId: z.string().trim().max(64).nullable().optional(),
    pageName: z.string().trim().max(191).nullable().optional(),
    dailySpendCap: z.coerce.number().min(0).max(100000).nullable().optional(),
    conversionFeedback: z.boolean().optional(),
  })
  .strict();

export const metaOAuthPagesDtoSchema = z
  .object({
    code: z.string().trim().min(6).max(4096).optional(),
    accessToken: z.string().trim().min(10).max(4096).optional(),
    redirectUri: z.string().trim().url().optional(),
  })
  .strict()
  .refine((val) => Boolean(val.code || val.accessToken), {
    message: 'Either OAuth code or accessToken is required',
  });

export const metaConnectPageDtoSchema = z
  .object({
    userAccessToken: z.string().trim().min(10).max(4096),
    pageId: z.string().trim().min(2).max(128),
  })
  .strict();

export const createExternalIntegrationDtoSchema = z
  .object({
    softwareName: z.string().trim().min(2).max(128),
    category: z.string().trim().min(2).max(64),
    apiEndpoint: z.string().trim().url().max(255),
    authType: z.string().trim().min(2).max(32),
    apiKey: z.string().trim().min(4).max(512).optional(),
    enabled: z.boolean().default(true),
    mappings: z.record(z.string(), z.unknown()).nullable().optional(),
    syncPreferences: z.record(z.string(), z.unknown()).nullable().optional(),
  })
  .strict();

export const createInstagramRuleDtoSchema = z
  .object({
    keyword: z.string().trim().min(1).max(128),
    publicReply: z.string().trim().max(1000).nullable().optional(),
    privateReply: z.string().trim().min(1).max(1000),
    enabled: z.boolean().default(true),
  })
  .strict();

export const updateExternalIntegrationDtoSchema = createExternalIntegrationDtoSchema
  .partial()
  .strict()
  .refine((val) => Object.keys(val).length > 0, {
    message: 'At least one field must be provided to update external integration',
  });

export const updateInstagramRuleDtoSchema = createInstagramRuleDtoSchema
  .partial()
  .strict()
  .refine((val) => Object.keys(val).length > 0, {
    message: 'At least one field must be provided to update Instagram rule',
  });

export interface IntegrationActorContext {
  userId: string;
  role: ActiveRole;
  tenantCustomerId: string | null;
}

export class IntegrationsService {
  private readonly metaClient: MetaGraphClient;

  constructor(
    private readonly getPrisma: () => PrismaClient = getPrismaClient,
    private readonly env: AppEnv = getEnv(),
    private readonly fetchImpl: typeof fetch = fetch,
    private readonly automationsService?: AutomationsService
  ) {
    this.metaClient = new MetaGraphClient(env, fetchImpl);
  }

  private requireCustomerId(actor: IntegrationActorContext): string {
    if (!actor.tenantCustomerId) {
      throw new BadRequestError('customerId is required');
    }
    return actor.tenantCustomerId;
  }

  // --- Lead Sources ---
  private decryptSourceCredentials(credentialsEncrypted: unknown): Record<string, string> {
    if (!credentialsEncrypted || typeof credentialsEncrypted !== 'object') return {};
    const cipher = (credentialsEncrypted as { encrypted?: unknown }).encrypted;
    if (typeof cipher !== 'string' || !cipher) return {};
    try {
      const parsed = JSON.parse(decryptSecret(cipher, this.env));
      return parsed && typeof parsed === 'object' ? (parsed as Record<string, string>) : {};
    } catch {
      return {};
    }
  }

  async listLeadSources(actor: IntegrationActorContext) {
    const prisma = this.getPrisma();
    const customerId = this.requireCustomerId(actor);
    const rows = await prisma.leadSource.findMany({
      where: { customerId },
      select: {
        id: true,
        customerId: true,
        sourceKey: true,
        name: true,
        connected: true,
        enabled: true,
        externalAccountId: true,
        tokenExpiresAt: true,
        metadata: true,
        receivedCount: true,
        lastSyncAt: true,
        lastTestStatus: true,
        credentialsEncrypted: true,
        fieldMapping: true,
        updatedAt: true,
      },
      orderBy: { name: 'asc' },
    });

    return rows.map(({ credentialsEncrypted, ...rest }) => ({
      ...rest,
      hasCredentials: Boolean(credentialsEncrypted),
    }));
  }

  async upsertLeadSource(
    sourceKey: string,
    dto: z.infer<typeof upsertLeadSourceDtoSchema>,
    actor: IntegrationActorContext
  ) {
    const prisma = this.getPrisma();
    const customerId = this.requireCustomerId(actor);
    const encryptedCreds = dto.credentials
      ? ({ encrypted: encryptSecret(JSON.stringify(dto.credentials), this.env) } as Prisma.InputJsonValue)
      : undefined;

    return prisma.leadSource.upsert({
      where: { customerId_sourceKey: { customerId, sourceKey } },
      update: {
        ...(dto.name !== undefined ? { name: dto.name } : {}),
        ...(dto.connected !== undefined ? { connected: dto.connected } : {}),
        ...(dto.enabled !== undefined ? { enabled: dto.enabled } : {}),
        ...(encryptedCreds !== undefined ? { credentialsEncrypted: encryptedCreds } : {}),
        ...(dto.fieldMapping !== undefined
          ? { fieldMapping: dto.fieldMapping as Prisma.InputJsonValue }
          : {}),
      },
      create: {
        customerId,
        sourceKey,
        name: dto.name ?? sourceKey,
        connected: dto.connected ?? false,
        enabled: dto.enabled ?? false,
        ...(encryptedCreds !== undefined ? { credentialsEncrypted: encryptedCreds } : {}),
        ...(dto.fieldMapping !== undefined
          ? { fieldMapping: dto.fieldMapping as Prisma.InputJsonValue }
          : {}),
      },
      select: {
        id: true,
        customerId: true,
        sourceKey: true,
        name: true,
        connected: true,
        enabled: true,
        externalAccountId: true,
        tokenExpiresAt: true,
        metadata: true,
        receivedCount: true,
        lastSyncAt: true,
        lastTestStatus: true,
        fieldMapping: true,
        updatedAt: true,
      },
    });
  }

  // --- Meta Ads ---
  async getMetaAds(actor: IntegrationActorContext) {
    const prisma = this.getPrisma();
    const customerId = this.requireCustomerId(actor);
    const ws = await prisma.metaAdsWorkspace.findUnique({ where: { customerId } });
    if (!ws) {
      return {
        customerId,
        connected: false,
        adAccountId: null,
        pageName: null,
        dailySpendCap: null,
        conversionFeedback: false,
      };
    }
    return {
      ...ws,
      dailySpendCap: ws.dailySpendCap !== null ? Number(ws.dailySpendCap) : null,
    };
  }

  async upsertMetaAds(dto: z.infer<typeof upsertMetaAdsDtoSchema>, actor: IntegrationActorContext) {
    const prisma = this.getPrisma();
    const customerId = this.requireCustomerId(actor);
    const updated = await prisma.metaAdsWorkspace.upsert({
      where: { customerId },
      update: {
        ...(dto.connected !== undefined ? { connected: dto.connected } : {}),
        ...(dto.adAccountId !== undefined ? { adAccountId: dto.adAccountId } : {}),
        ...(dto.pageName !== undefined ? { pageName: dto.pageName } : {}),
        ...(dto.dailySpendCap !== undefined
          ? { dailySpendCap: dto.dailySpendCap !== null ? dto.dailySpendCap.toFixed(4) : null }
          : {}),
        ...(dto.conversionFeedback !== undefined
          ? { conversionFeedback: dto.conversionFeedback }
          : {}),
      },
      create: {
        customerId,
        connected: dto.connected ?? false,
        adAccountId: dto.adAccountId ?? null,
        pageName: dto.pageName ?? null,
        dailySpendCap:
          dto.dailySpendCap !== undefined && dto.dailySpendCap !== null
            ? dto.dailySpendCap.toFixed(4)
            : null,
        conversionFeedback: dto.conversionFeedback ?? false,
      },
    });

    return {
      ...updated,
      dailySpendCap: updated.dailySpendCap !== null ? Number(updated.dailySpendCap) : null,
    };
  }

  // --- External Integrations ---
  async listExternalIntegrations(actor: IntegrationActorContext) {
    const prisma = this.getPrisma();
    const customerId = this.requireCustomerId(actor);
    return prisma.externalIntegration.findMany({
      where: { customerId, deletedAt: null },
      select: {
        id: true,
        customerId: true,
        softwareName: true,
        category: true,
        apiEndpoint: true,
        authType: true,
        connected: true,
        enabled: true,
        lastSyncAt: true,
        lastSyncStatus: true,
        mappings: true,
        syncPreferences: true,
        createdAt: true,
        updatedAt: true,
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async createExternalIntegration(
    dto: z.infer<typeof createExternalIntegrationDtoSchema>,
    actor: IntegrationActorContext
  ) {
    const prisma = this.getPrisma();
    const customerId = this.requireCustomerId(actor);
    return prisma.externalIntegration.create({
      data: {
        customerId,
        softwareName: dto.softwareName,
        category: dto.category,
        apiEndpoint: dto.apiEndpoint,
        authType: dto.authType,
        apiKeyEncrypted: dto.apiKey ? encryptSecret(dto.apiKey, this.env) : null,
        connected: Boolean(dto.apiKey),
        enabled: dto.enabled,
        mappings: dto.mappings ? (dto.mappings as Prisma.InputJsonValue) : undefined,
        syncPreferences: dto.syncPreferences
          ? (dto.syncPreferences as Prisma.InputJsonValue)
          : undefined,
      },
      select: {
        id: true,
        customerId: true,
        softwareName: true,
        category: true,
        apiEndpoint: true,
        authType: true,
        connected: true,
        enabled: true,
        createdAt: true,
      },
    });
  }

  async triggerExternalSync(id: string, actor: IntegrationActorContext) {
    const prisma = this.getPrisma();
    const integration = await prisma.externalIntegration.findFirst({
      where: {
        id,
        deletedAt: null,
        ...(actor.role !== ACTIVE_ROLES.SUPER_ADMIN && actor.tenantCustomerId
          ? { customerId: actor.tenantCustomerId }
          : {}),
      },
    });
    if (!integration) throw new NotFoundError('External integration not found');

    const now = new Date();
    return prisma.$transaction(async (tx) => {
      await tx.externalIntegration.update({
        where: { id: integration.id },
        data: { lastSyncAt: now, lastSyncStatus: 'Success' },
      });

      return tx.externalSyncLog.create({
        data: {
          customerId: integration.customerId,
          integrationId: integration.id,
          action: 'MANUAL_SYNC',
          recordsProcessed: 0,
          successRecords: 0,
          failedRecords: 0,
          status: 'Success',
          message: 'Sync job recorded',
        },
      });
    });
  }

  // --- Instagram Comment Rules ---
  async listInstagramRules(actor: IntegrationActorContext) {
    const prisma = this.getPrisma();
    const customerId = this.requireCustomerId(actor);
    return prisma.instagramCommentRule.findMany({
      where: { customerId },
      orderBy: { createdAt: 'desc' },
    });
  }

  async createInstagramRule(
    dto: z.infer<typeof createInstagramRuleDtoSchema>,
    actor: IntegrationActorContext
  ) {
    const prisma = this.getPrisma();
    const customerId = this.requireCustomerId(actor);
    return prisma.instagramCommentRule.create({
      data: {
        customerId,
        keyword: dto.keyword,
        publicReply: dto.publicReply ?? null,
        privateReply: dto.privateReply,
        enabled: dto.enabled,
      },
    });
  }

  async deleteInstagramRule(id: string, actor: IntegrationActorContext) {
    const prisma = this.getPrisma();
    const existing = await prisma.instagramCommentRule.findFirst({
      where: {
        id,
        ...(actor.role !== ACTIVE_ROLES.SUPER_ADMIN && actor.tenantCustomerId
          ? { customerId: actor.tenantCustomerId }
          : {}),
      },
      select: { id: true },
    });
    if (!existing) throw new NotFoundError('Instagram comment rule not found');
    await prisma.instagramCommentRule.delete({ where: { id } });
  }

  async updateExternalIntegration(
    id: string,
    dto: z.infer<typeof updateExternalIntegrationDtoSchema>,
    actor: IntegrationActorContext
  ) {
    const prisma = this.getPrisma();
    const existing = await prisma.externalIntegration.findFirst({
      where: {
        id,
        deletedAt: null,
        ...(actor.role !== ACTIVE_ROLES.SUPER_ADMIN && actor.tenantCustomerId
          ? { customerId: actor.tenantCustomerId }
          : {}),
      },
      select: { id: true },
    });
    if (!existing) throw new NotFoundError('External integration not found');

    return prisma.externalIntegration.update({
      where: { id: existing.id },
      data: {
        ...(dto.softwareName !== undefined ? { softwareName: dto.softwareName } : {}),
        ...(dto.category !== undefined ? { category: dto.category } : {}),
        ...(dto.apiEndpoint !== undefined ? { apiEndpoint: dto.apiEndpoint } : {}),
        ...(dto.authType !== undefined ? { authType: dto.authType } : {}),
        ...(dto.apiKey !== undefined ? { apiKeyEncrypted: encryptSecret(dto.apiKey, this.env), connected: true } : {}),
        ...(dto.enabled !== undefined ? { enabled: dto.enabled } : {}),
        ...(dto.mappings !== undefined ? { mappings: dto.mappings as Prisma.InputJsonValue } : {}),
        ...(dto.syncPreferences !== undefined ? { syncPreferences: dto.syncPreferences as Prisma.InputJsonValue } : {}),
      },
      select: {
        id: true,
        customerId: true,
        softwareName: true,
        category: true,
        apiEndpoint: true,
        authType: true,
        connected: true,
        enabled: true,
        lastSyncAt: true,
        lastSyncStatus: true,
        mappings: true,
        syncPreferences: true,
        updatedAt: true,
      },
    });
  }

  async deleteExternalIntegration(id: string, actor: IntegrationActorContext) {
    const prisma = this.getPrisma();
    const existing = await prisma.externalIntegration.findFirst({
      where: {
        id,
        deletedAt: null,
        ...(actor.role !== ACTIVE_ROLES.SUPER_ADMIN && actor.tenantCustomerId
          ? { customerId: actor.tenantCustomerId }
          : {}),
      },
      select: { id: true },
    });
    if (!existing) throw new NotFoundError('External integration not found');
    await prisma.externalIntegration.update({
      where: { id: existing.id },
      data: { deletedAt: new Date() },
    });
  }

  async updateInstagramRule(
    id: string,
    dto: z.infer<typeof updateInstagramRuleDtoSchema>,
    actor: IntegrationActorContext
  ) {
    const prisma = this.getPrisma();
    const existing = await prisma.instagramCommentRule.findFirst({
      where: {
        id,
        ...(actor.role !== ACTIVE_ROLES.SUPER_ADMIN && actor.tenantCustomerId
          ? { customerId: actor.tenantCustomerId }
          : {}),
      },
      select: { id: true },
    });
    if (!existing) throw new NotFoundError('Instagram comment rule not found');
    return prisma.instagramCommentRule.update({
      where: { id: existing.id },
      data: {
        ...(dto.keyword !== undefined ? { keyword: dto.keyword } : {}),
        ...(dto.publicReply !== undefined ? { publicReply: dto.publicReply } : {}),
        ...(dto.privateReply !== undefined ? { privateReply: dto.privateReply } : {}),
        ...(dto.enabled !== undefined ? { enabled: dto.enabled } : {}),
      },
    });
  }

  async listInstagramLogs(actor: IntegrationActorContext) {
    const prisma = this.getPrisma();
    const customerId = this.requireCustomerId(actor);
    return prisma.instagramCommentLog.findMany({
      where: { customerId },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
  }

  async listExternalSyncLogs(actor: IntegrationActorContext) {
    const prisma = this.getPrisma();
    const customerId = this.requireCustomerId(actor);
    return prisma.externalSyncLog.findMany({
      where: { customerId },
      include: {
        integration: { select: { id: true, softwareName: true, category: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
  }

  async syncGoogleSheets(actor: IntegrationActorContext) {
    const prisma = this.getPrisma();
    const customerId = this.requireCustomerId(actor);
    const source = await prisma.leadSource.findUnique({
      where: { customerId_sourceKey: { customerId, sourceKey: 'google_sheets' } },
    });

    if (!source) {
      throw new NotFoundError('Google Sheets lead source is not configured for this workspace');
    }

    const creds = this.decryptSourceCredentials(source.credentialsEncrypted);
    const mapping = (source.fieldMapping && typeof source.fieldMapping === 'object'
      ? source.fieldMapping
      : {}) as Record<string, string>;
    const spreadsheetId = mapping.spreadsheetId || mapping._spreadsheetId || creds.spreadsheetId;
    const sheetName = mapping.sheetName || mapping._sheetName || creds.sheetName || 'Sheet1';
    const apiKey = creds.apiKey || creds.googleSheetsApiKey;

    if (!apiKey) {
      throw new BadRequestError(
        'Google Sheets API Key is not configured in this workspace (save it in Lead Sources -> Google Sheets)'
      );
    }
    if (!spreadsheetId) {
      throw new BadRequestError('Spreadsheet ID is not configured in Google Sheets mapping');
    }

    const range = encodeURIComponent(`${sheetName}!A1:Z500`);
    const url = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}/values/${range}?key=${encodeURIComponent(apiKey)}`;

    const res = await this.fetchImpl(url, { signal: AbortSignal.timeout(15000) });
    const data = (await res.json().catch(() => ({}))) as {
      values?: string[][];
      error?: { message?: string };
    };

    if (!res.ok) {
      throw new BadRequestError(
        data?.error?.message || `Google Sheets API error (${res.status})`
      );
    }

    const rows = Array.isArray(data.values) ? data.values : [];
    if (rows.length < 2) {
      return { syncedRows: 0, importedLeads: 0 };
    }

    const headerRow = rows[0] ?? [];
    const headers = headerRow.map((h) => String(h).trim().toLowerCase());
    const findCol = (candidates: string[]) =>
      headers.findIndex((h) => candidates.some((c) => h.includes(c)));

    const nameIdx = findCol(['name', 'full_name', 'customer']);
    const phoneIdx = findCol(['phone', 'mobile', 'whatsapp']);
    const emailIdx = findCol(['email', 'mail']);
    const countryIdx = findCol(['country', 'region']);

    let importedLeads = 0;
    for (const row of rows.slice(1)) {
      const rawPhone = phoneIdx >= 0 ? String(row[phoneIdx] || '').trim() : '';
      const phone = normalizePhoneE164(rawPhone);
      if (!phone) continue;

      const name =
        (nameIdx >= 0 ? String(row[nameIdx] || '').trim() : '') || 'Google Sheets Lead';
      const email =
        emailIdx >= 0 && String(row[emailIdx] || '').trim()
          ? String(row[emailIdx]).trim()
          : null;
      const country =
        countryIdx >= 0 && String(row[countryIdx] || '').trim()
          ? String(row[countryIdx]).trim()
          : null;

      const res = await upsertSharedLeadSafe(
        prisma,
        {
          customerId,
          leadSourceId: source.id,
          name,
          phone,
          email,
          country,
          source: 'Google Sheets',
          stage: 'New',
          consentStatus: 'Opted_In',
          attribution: { platform: 'Google Sheets' },
        },
        'merge_preserve'
      );

      if (res.leadCreated) {
        importedLeads += 1;
        realtimeEmitter.emitToSharedLeadAdmins('lead:created', res.lead);
        if (this.automationsService) {
          await this.automationsService
            .fireEventTrigger({
              customerId,
              eventType: 'lead.created',
              recipientName: res.lead.name,
              recipientPhone: res.lead.phone,
              duplicateKey: `lead.created:${res.lead.id}`,
              variables: { name: res.lead.name, source: 'Google Sheets' },
            })
            .catch(() => {});
        }
      }
    }

    await prisma.leadSource.update({
      where: { id: source.id },
      data: {
        receivedCount: { increment: importedLeads },
        lastSyncAt: new Date(),
        lastTestStatus: 'Success',
      },
    });

    return {
      syncedRows: rows.length - 1,
      importedLeads,
    };
  }

  async testLeadSourceConnection(sourceKey: string, actor: IntegrationActorContext) {
    const prisma = this.getPrisma();
    const customerId = this.requireCustomerId(actor);
    const source = await prisma.leadSource.findUnique({
      where: { customerId_sourceKey: { customerId, sourceKey } },
    });
    if (!source) {
      throw new NotFoundError(`Lead source "${sourceKey}" is not configured yet`);
    }

    const creds = this.decryptSourceCredentials(source.credentialsEncrypted);
    const mapping =
      source.fieldMapping && typeof source.fieldMapping === 'object'
        ? (source.fieldMapping as Record<string, unknown>)
        : {};

    if (sourceKey === 'google_ads') {
      const webhookKey = String(creds.webhookKey || '').trim();
      const ok = Boolean(webhookKey) && source.enabled;
      const status = ok ? 'Success' : !webhookKey ? 'MissingKey' : 'Disabled';
      await prisma.leadSource.update({
        where: { id: source.id },
        data: { lastTestStatus: status },
      });
      return {
        ok,
        sourceKey,
        status,
        message: ok
          ? 'Google Ads webhook secret key is configured and source is active.'
          : !webhookKey
            ? 'Save your Google Ads webhook key (google_key) first.'
            : 'Google Ads source is currently disabled. Turn ON the toggle to accept leads.',
      };
    }

    if (sourceKey === 'google_sheets') {
      const apiKey = String(creds.apiKey || creds.googleSheetsApiKey || '').trim();
      const spreadsheetId = String(creds.spreadsheetId || mapping._spreadsheetId || '').trim();
      const sheetName = String(creds.sheetName || mapping._sheetName || 'Sheet1').trim();
      if (!apiKey || !spreadsheetId) {
        await prisma.leadSource.update({
          where: { id: source.id },
          data: { lastTestStatus: 'MissingCredentials' },
        });
        return {
          ok: false,
          sourceKey,
          status: 'MissingCredentials',
          message: 'Save both Google Sheets API Key and Spreadsheet ID first.',
        };
      }
      const range = encodeURIComponent(`${sheetName}!A1:Z2`);
      const url = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
        spreadsheetId
      )}/values/${range}?key=${encodeURIComponent(apiKey)}`;
      const response = await this.fetchImpl(url, { signal: AbortSignal.timeout(10000) });
      const ok = response.ok;
      const status = ok ? 'Success' : `HTTP_${response.status}`;
      await prisma.leadSource.update({
        where: { id: source.id },
        data: { lastTestStatus: status },
      });
      return {
        ok,
        sourceKey,
        status,
        message: ok
          ? `Verified access to spreadsheet tab "${sheetName}".`
          : `Google Sheets API check failed (${response.status}). Ensure the sheet is shared/accessible via API key.`,
      };
    }

    if (sourceKey === 'meta_ads') {
      const pageId = String(source.externalAccountId || creds.pageId || mapping.pageId || '').trim();
      const accessToken = String(creds.accessToken || '').trim();
      if (!pageId || !accessToken) {
        await prisma.leadSource.update({
          where: { id: source.id },
          data: { lastTestStatus: 'MissingCredentials' },
        });
        return {
          ok: false,
          sourceKey,
          status: 'MissingCredentials',
          message: 'Connect a Facebook Page or save Page ID and Page Leadgen Access Token first.',
        };
      }
      const version = this.env.META_GRAPH_API_VERSION || 'v21.0';
      const response = await this.fetchImpl(
        `https://graph.facebook.com/${version}/${encodeURIComponent(pageId)}?fields=id,name`,
        {
          headers: { Authorization: `Bearer ${accessToken}` },
          signal: AbortSignal.timeout(10000),
        }
      );
      const data = (await response.json().catch(() => ({}))) as { name?: string; error?: { message?: string } };
      const ok = response.ok && Boolean(data.name || data.error === undefined);
      let leadgenSubscribed = false;
      let leadForms: Array<{ id: string; name: string; status?: string; leads_count?: number }> = [];
      if (ok) {
        const subApps = await this.metaClient
          .getPageSubscribedApps({ pageId, pageAccessToken: accessToken })
          .catch(() => []);
        leadgenSubscribed = subApps.some(
          (app) => Array.isArray(app.subscribed_fields) && app.subscribed_fields.includes('leadgen')
        );
        leadForms = await this.metaClient
          .listPageLeadForms({ pageId, pageAccessToken: accessToken })
          .catch(() => []);
      }
      const existingMeta =
        source.metadata && typeof source.metadata === 'object'
          ? (source.metadata as Record<string, unknown>)
          : {};
      const status = ok ? 'Success' : 'Failed';
      await prisma.leadSource.update({
        where: { id: source.id },
        data: {
          lastTestStatus: status,
          ...(ok
            ? {
                metadata: {
                  ...existingMeta,
                  pageId,
                  pageName: data.name || existingMeta.pageName || pageId,
                  webhookSubscribed: leadgenSubscribed,
                  leadForms,
                } as Prisma.InputJsonValue,
              }
            : {}),
        },
      });
      return {
        ok,
        sourceKey,
        status,
        leadgenSubscribed,
        leadFormsCount: leadForms.length,
        message: ok
          ? `Connected to Meta Page "${data.name || pageId}"${leadgenSubscribed ? ' (leadgen webhook active)' : ''}.`
          : data.error?.message || `Meta Page verification failed (${response.status}).`,
      };
    }

    return { ok: true, sourceKey, status: 'Success', message: 'Configuration stored.' };
  }

  async discoverMetaPages(
    dto: z.infer<typeof metaOAuthPagesDtoSchema>,
    actor: IntegrationActorContext
  ) {
    this.requireCustomerId(actor);
    let userAccessToken = dto.accessToken || '';
    if (dto.code) {
      const exchanged = await this.metaClient.exchangeOAuthCode({
        code: dto.code,
        redirectUri: dto.redirectUri,
      });
      userAccessToken = exchanged.access_token;
      try {
        const ll = await this.metaClient.exchangeLongLivedToken({ accessToken: userAccessToken });
        if (ll.access_token) userAccessToken = ll.access_token;
      } catch {
        // Keep initial token if long-lived exchange is not applicable
      }
    }

    const pages = await this.metaClient.listUserPages({ accessToken: userAccessToken });
    return {
      userAccessToken,
      pages: pages.map((p) => ({
        id: p.id,
        name: p.name,
        instagramBusinessAccount: p.instagram_business_account || null,
      })),
    };
  }

  async connectMetaPage(
    dto: z.infer<typeof metaConnectPageDtoSchema>,
    actor: IntegrationActorContext
  ) {
    const prisma = this.getPrisma();
    const customerId = this.requireCustomerId(actor);
    const pages = await this.metaClient.listUserPages({ accessToken: dto.userAccessToken });
    const selectedPage = pages.find((p) => p.id === dto.pageId);
    if (!selectedPage) {
      throw new NotFoundError('Selected Facebook Page was not found for this Meta account');
    }

    const pageAccessToken = selectedPage.access_token || dto.userAccessToken;
    const subRes = await this.metaClient
      .subscribePageLeadgen({
        pageId: selectedPage.id,
        pageAccessToken,
      })
      .catch(() => ({ success: false }));
    const leadForms = await this.metaClient
      .listPageLeadForms({
        pageId: selectedPage.id,
        pageAccessToken,
      })
      .catch(() => []);

    const existing = await prisma.leadSource.findUnique({
      where: { customerId_sourceKey: { customerId, sourceKey: 'meta_ads' } },
    });
    const existingMapping =
      existing?.fieldMapping && typeof existing.fieldMapping === 'object'
        ? (existing.fieldMapping as Record<string, unknown>)
        : {};

    const credentialsEncrypted = {
      encrypted: encryptSecret(
        JSON.stringify({
          pageId: selectedPage.id,
          accessToken: pageAccessToken,
        }),
        this.env
      ),
    } as Prisma.InputJsonValue;

    const metadata = {
      pageId: selectedPage.id,
      pageName: selectedPage.name,
      instagramAccountId: selectedPage.instagram_business_account?.id ?? null,
      instagramUsername: selectedPage.instagram_business_account?.username ?? null,
      webhookSubscribed: subRes.success,
      leadForms,
    };

    const saved = await prisma.leadSource.upsert({
      where: { customerId_sourceKey: { customerId, sourceKey: 'meta_ads' } },
      update: {
        connected: true,
        enabled: true,
        externalAccountId: selectedPage.id,
        metadata: metadata as Prisma.InputJsonValue,
        credentialsEncrypted,
        fieldMapping: { ...existingMapping, pageId: selectedPage.id } as Prisma.InputJsonValue,
        lastTestStatus: subRes.success ? 'Success' : 'Connected',
        lastSyncAt: new Date(),
      },
      create: {
        customerId,
        sourceKey: 'meta_ads',
        name: 'Meta Ads (Facebook & Instagram)',
        connected: true,
        enabled: true,
        externalAccountId: selectedPage.id,
        metadata: metadata as Prisma.InputJsonValue,
        credentialsEncrypted,
        fieldMapping: { pageId: selectedPage.id } as Prisma.InputJsonValue,
        lastTestStatus: subRes.success ? 'Success' : 'Connected',
        lastSyncAt: new Date(),
      },
    });

    return {
      ...saved,
      credentialsEncrypted: undefined,
      hasCredentials: true,
    };
  }

  async testExternalIntegration(id: string, actor: IntegrationActorContext) {
    const prisma = this.getPrisma();
    const existing = await prisma.externalIntegration.findFirst({
      where: {
        id,
        deletedAt: null,
        ...(actor.role !== ACTIVE_ROLES.SUPER_ADMIN && actor.tenantCustomerId
          ? { customerId: actor.tenantCustomerId }
          : {}),
      },
    });
    if (!existing) throw new NotFoundError('External integration not found');

    let parsedUrl: URL;
    try {
      parsedUrl = new URL(existing.apiEndpoint);
    } catch {
      throw new BadRequestError('Invalid integration endpoint URL');
    }

    const host = parsedUrl.hostname.toLowerCase();
    const blockedHosts = ['localhost', '127.0.0.1', '0.0.0.0', '::1', '169.254.169.254'];
    if (
      !['https:', 'http:'].includes(parsedUrl.protocol) ||
      blockedHosts.includes(host) ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
    ) {
      throw new BadRequestError('Private/local endpoint addresses are not allowed for outbound checks');
    }

    const started = Date.now();
    try {
      const response = await this.fetchImpl(parsedUrl.toString(), {
        method: 'HEAD',
        signal: AbortSignal.timeout(8000),
      });
      const latencyMs = Date.now() - started;
      const ok = response.status < 500;
      await prisma.externalIntegration.update({
        where: { id: existing.id },
        data: { lastSyncAt: new Date(), lastSyncStatus: ok ? 'Healthy' : `HTTP_${response.status}` },
      });
      return {
        ok,
        latencyMs,
        status: response.status,
        message: ok
          ? `Endpoint reachable (${response.status}) in ${latencyMs}ms.`
          : `Endpoint returned HTTP ${response.status}.`,
      };
    } catch (err) {
      const latencyMs = Date.now() - started;
      await prisma.externalIntegration
        .update({
          where: { id: existing.id },
          data: { lastSyncAt: new Date(), lastSyncStatus: 'Unreachable' },
        })
        .catch(() => {});
      return {
        ok: false,
        latencyMs,
        status: 0,
        message: err instanceof Error ? err.message : 'Connection failed',
      };
    }
  }
}
