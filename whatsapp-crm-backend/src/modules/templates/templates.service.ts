import type { Prisma, PrismaClient, TemplateStatus } from '@prisma/client';
import { ACTIVE_ROLES, type ActiveRole } from '../../common/constants/roles';
import { BadRequestError, ConflictError, NotFoundError } from '../../common/errors/AppError';
import { MetaGraphClient } from '../../common/services/metaGraphClient';
import { decryptSecret } from '../../common/utils/crypto';
import { buildPaginationMeta } from '../../common/utils/pagination';
import { getPrismaClient } from '../../config/database';
import { getEnv, type AppEnv } from '../../config/env';
import type {
  CreateTemplateDto,
  ListTemplatesQuery,
  UpdateTemplateDto,
} from './templates.dto';

export interface TemplateActorContext {
  userId: string;
  role: ActiveRole;
  tenantCustomerId: string | null;
}

function mapMetaTemplateStatus(metaStatus: string | undefined): TemplateStatus {
  const s = (metaStatus || '').toUpperCase();
  if (s === 'APPROVED') return 'Approved';
  if (s === 'REJECTED' || s === 'DISABLED') return 'Rejected';
  return 'Pending';
}

export class TemplatesService {
  private readonly metaClient: MetaGraphClient;

  constructor(
    private readonly getPrisma: () => PrismaClient = getPrismaClient,
    private readonly env: AppEnv = getEnv(),
    metaClient?: MetaGraphClient
  ) {
    this.metaClient = metaClient ?? new MetaGraphClient(this.env);
  }

  private resolveCustomerId(dtoCustomerId: string | undefined, actor: TemplateActorContext): string {
    const customerId =
      actor.role === ACTIVE_ROLES.SUPER_ADMIN
        ? (dtoCustomerId ?? actor.tenantCustomerId)
        : actor.tenantCustomerId;
    if (!customerId) {
      throw new BadRequestError('customerId is required');
    }
    return customerId;
  }

  async list(query: ListTemplatesQuery, actor: TemplateActorContext) {
    const prisma = this.getPrisma();
    const where: Prisma.WhatsAppTemplateWhereInput = {
      deletedAt: null,
      ...(actor.tenantCustomerId ? { customerId: actor.tenantCustomerId } : {}),
      ...(query.category ? { category: query.category } : {}),
      ...(query.status ? { status: query.status } : {}),
      ...(query.search
        ? {
            OR: [
              { name: { contains: query.search, mode: 'insensitive' } },
              { title: { contains: query.search, mode: 'insensitive' } },
              { body: { contains: query.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const skip = (query.page - 1) * query.limit;
    const [items, total] = await Promise.all([
      prisma.whatsAppTemplate.findMany({
        where,
        skip,
        take: query.limit,
        orderBy: { createdAt: 'desc' },
      }),
      prisma.whatsAppTemplate.count({ where }),
    ]);

    return {
      items,
      meta: buildPaginationMeta(total, query.page, query.limit),
    };
  }

  async create(dto: CreateTemplateDto, actor: TemplateActorContext) {
    const prisma = this.getPrisma();
    const customerId = this.resolveCustomerId(dto.customerId, actor);

    const existing = await prisma.whatsAppTemplate.findFirst({
      where: { customerId, name: dto.name, language: dto.language, deletedAt: null },
      select: { id: true },
    });
    if (existing) {
      throw new ConflictError('A template with this name and language already exists');
    }

    return prisma.whatsAppTemplate.create({
      data: {
        customerId,
        name: dto.name,
        title: dto.title,
        category: dto.category,
        language: dto.language,
        status: 'Draft',
        header: dto.header ? (dto.header as Prisma.InputJsonValue) : undefined,
        body: dto.body,
        footer: dto.footer ?? null,
        variables: dto.variables ? (dto.variables as Prisma.InputJsonValue) : undefined,
        buttons: dto.buttons ? (dto.buttons as Prisma.InputJsonValue) : undefined,
      },
    });
  }

  private async findScopedTemplate(id: string, actor: TemplateActorContext) {
    const prisma = this.getPrisma();
    const tpl = await prisma.whatsAppTemplate.findFirst({
      where: {
        id,
        deletedAt: null,
        ...(actor.role !== ACTIVE_ROLES.SUPER_ADMIN && actor.tenantCustomerId
          ? { customerId: actor.tenantCustomerId }
          : {}),
      },
    });
    if (!tpl) {
      throw new NotFoundError('WhatsApp template not found');
    }
    return tpl;
  }

  async update(id: string, dto: UpdateTemplateDto, actor: TemplateActorContext) {
    const prisma = this.getPrisma();
    await this.findScopedTemplate(id, actor);

    return prisma.whatsAppTemplate.update({
      where: { id },
      data: {
        ...(dto.title !== undefined ? { title: dto.title } : {}),
        ...(dto.category !== undefined ? { category: dto.category } : {}),
        ...(dto.header !== undefined ? { header: dto.header as Prisma.InputJsonValue } : {}),
        ...(dto.body !== undefined ? { body: dto.body } : {}),
        ...(dto.footer !== undefined ? { footer: dto.footer } : {}),
        ...(dto.variables !== undefined
          ? { variables: dto.variables as Prisma.InputJsonValue }
          : {}),
        ...(dto.buttons !== undefined ? { buttons: dto.buttons as Prisma.InputJsonValue } : {}),
      },
    });
  }

  async submit(id: string, actor: TemplateActorContext) {
    const prisma = this.getPrisma();
    const tpl = await this.findScopedTemplate(id, actor);
    if (tpl.status === 'Approved') {
      throw new BadRequestError('Template is already approved');
    }

    let metaTemplateId = tpl.metaTemplateId;
    let nextStatus: TemplateStatus = 'Pending';

    if (typeof (prisma as unknown as { channelAccount?: unknown }).channelAccount === 'object') {
      const channel = await prisma.channelAccount.findFirst({
        where: { customerId: tpl.customerId, channelType: 'WhatsApp', status: 'connected' },
      });

      if (channel?.wabaId) {
        let accessToken = this.env.META_SYSTEM_USER_TOKEN || null;
        if (channel.accessTokenEncrypted) {
          try {
            accessToken = decryptSecret(channel.accessTokenEncrypted, this.env);
          } catch {
            // Keep env fallback if decryption fails
          }
        }

        if (accessToken) {
          const components: unknown[] = [];
          if (tpl.header && typeof tpl.header === 'object') {
            components.push({ type: 'HEADER', ...(tpl.header as Record<string, unknown>) });
          }
          components.push({ type: 'BODY', text: tpl.body });
          if (tpl.footer) {
            components.push({ type: 'FOOTER', text: tpl.footer });
          }
          if (Array.isArray(tpl.buttons) && tpl.buttons.length > 0) {
            components.push({ type: 'BUTTONS', buttons: tpl.buttons });
          }

          const metaRes = await this.metaClient.submitWhatsAppTemplate({
            wabaId: channel.wabaId,
            accessToken,
            name: tpl.name,
            category: tpl.category.toUpperCase() as 'MARKETING' | 'UTILITY' | 'AUTHENTICATION',
            language: tpl.language,
            components,
          });
          metaTemplateId = metaRes.externalTemplateId;
          nextStatus = mapMetaTemplateStatus(metaRes.status);
        }
      }
    }

    return prisma.whatsAppTemplate.update({
      where: { id },
      data: {
        status: nextStatus,
        metaTemplateId,
        rejectionReason: null,
      },
    });
  }

  async syncFromMeta(actor: TemplateActorContext) {
    const prisma = this.getPrisma();
    const customerId = this.resolveCustomerId(undefined, actor);

    const channel = await prisma.channelAccount.findFirst({
      where: { customerId, channelType: 'WhatsApp', status: 'connected' },
    });

    if (!channel?.wabaId) {
      throw new BadRequestError('WhatsApp Business WABA ID is not connected for this workspace');
    }

    let accessToken = this.env.META_SYSTEM_USER_TOKEN || null;
    if (channel.accessTokenEncrypted) {
      try {
        accessToken = decryptSecret(channel.accessTokenEncrypted, this.env);
      } catch {
        accessToken = this.env.META_SYSTEM_USER_TOKEN || null;
      }
    }

    if (!accessToken) {
      throw new BadRequestError('WhatsApp Cloud API access token is missing');
    }

    const remoteTemplates = await this.metaClient.listWhatsAppTemplates({
      wabaId: channel.wabaId,
      accessToken,
    });

    let updatedCount = 0;
    for (const remote of remoteTemplates) {
      const status = mapMetaTemplateStatus(remote.status);
      const res = await prisma.whatsAppTemplate.updateMany({
        where: {
          customerId,
          name: remote.name,
          language: remote.language,
          deletedAt: null,
        },
        data: {
          status,
          metaTemplateId: remote.id,
        },
      });
      updatedCount += res.count;
    }

    return {
      syncedFromMeta: remoteTemplates.length,
      updatedTemplates: updatedCount,
    };
  }

  async softDelete(id: string, actor: TemplateActorContext) {
    const prisma = this.getPrisma();
    await this.findScopedTemplate(id, actor);
    await prisma.whatsAppTemplate.update({
      where: { id },
      data: { deletedAt: new Date() },
    });
  }
}
