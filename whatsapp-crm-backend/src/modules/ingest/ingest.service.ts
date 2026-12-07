import crypto from 'node:crypto';
import type { Prisma, PrismaClient } from '@prisma/client';
import { z } from 'zod';
import {
  BadRequestError,
  ForbiddenError,
  NotFoundError,
  UnauthorizedError,
} from '../../common/errors/AppError';
import { decryptSecret } from '../../common/utils/crypto';
import { getPrismaClient } from '../../config/database';
import { getEnv, type AppEnv } from '../../config/env';
import { AutomationsService } from '../automations/automations.service';

export const inboundEventTypeEnum = z.enum([
  'customer.upsert',
  'lead.created',
  'appointment.booked',
  'appointment.rescheduled',
  'appointment.cancelled',
  'payment.due',
  'payment.received',
]);

export const inboundEventDtoSchema = z
  .object({
    externalEventId: z.string().trim().min(2).max(191),
    eventType: inboundEventTypeEnum,
    integrationId: z.string().uuid().optional(),
    data: z.record(z.string(), z.unknown()),
  })
  .strict();

export const createWorkspaceApiKeyDtoSchema = z
  .object({
    name: z.string().trim().min(2).max(128),
    integrationId: z.string().uuid().optional(),
  })
  .strict();

export const googleAdsLeadWebhookDtoSchema = z
  .object({
    lead_id: z.string().trim().min(1).max(191),
    google_key: z.string().trim().optional(),
    campaign_id: z.union([z.string(), z.number()]).optional(),
    adgroup_id: z.union([z.string(), z.number()]).optional(),
    form_id: z.union([z.string(), z.number()]).optional(),
    user_column_data: z
      .array(
        z.object({
          column_id: z.string().optional(),
          column_name: z.string().optional(),
          string_value: z.string().optional(),
        })
      )
      .optional(),
    name: z.string().optional(),
    phone: z.string().optional(),
    email: z.string().optional(),
  })
  .passthrough();

export type InboundEventDto = z.infer<typeof inboundEventDtoSchema>;

export function normalizePhoneE164(raw: string): string {
  const trimmed = raw.trim();
  const digits = trimmed.replace(/\D/g, '');
  if (!digits) return '';
  return trimmed.startsWith('+') ? `+${digits}` : `+${digits}`;
}

export function hashApiKey(rawKey: string): string {
  return crypto.createHash('sha256').update(rawKey).digest('hex');
}

export function applyFieldMapping(
  rawData: Record<string, unknown>,
  mappings: unknown
): Record<string, unknown> {
  if (!mappings || typeof mappings !== 'object' || Array.isArray(mappings)) {
    return { ...rawData };
  }
  const result: Record<string, unknown> = { ...rawData };
  for (const [sourceField, targetField] of Object.entries(
    mappings as Record<string, unknown>
  )) {
    if (
      typeof targetField === 'string' &&
      targetField.trim() &&
      rawData[sourceField] !== undefined &&
      result[targetField] === undefined
    ) {
      result[targetField] = rawData[sourceField];
    }
  }
  return result;
}

export class IngestService {
  constructor(
    private readonly getPrisma: () => PrismaClient = getPrismaClient,
    private readonly env: AppEnv = getEnv(),
    private readonly automationsService: AutomationsService = new AutomationsService(getPrisma)
  ) {}

  async createApiKey(
    customerId: string,
    dto: z.infer<typeof createWorkspaceApiKeyDtoSchema>
  ) {
    const prisma = this.getPrisma();
    const rawSecret = `wcrm_live_${crypto.randomBytes(24).toString('hex')}`;
    const keyPrefix = rawSecret.slice(0, 18);
    const keyHash = hashApiKey(rawSecret);

    const record = await prisma.workspaceApiKey.create({
      data: {
        customerId,
        integrationId: dto.integrationId ?? null,
        name: dto.name,
        keyPrefix,
        keyHash,
      },
      select: {
        id: true,
        customerId: true,
        integrationId: true,
        name: true,
        keyPrefix: true,
        lastUsedAt: true,
        revokedAt: true,
        createdAt: true,
      },
    });

    return {
      ...record,
      apiKey: rawSecret,
      ingestUrl: `${this.env.APP_PUBLIC_URL.replace(/\/+$/, '')}${this.env.API_PREFIX}/ingest/events`,
    };
  }

  async listApiKeys(customerId: string) {
    const prisma = this.getPrisma();
    const keys = await prisma.workspaceApiKey.findMany({
      where: { customerId },
      select: {
        id: true,
        customerId: true,
        integrationId: true,
        name: true,
        keyPrefix: true,
        lastUsedAt: true,
        revokedAt: true,
        createdAt: true,
      },
      orderBy: { createdAt: 'desc' },
    });

    return {
      keys,
      ingestUrl: `${this.env.APP_PUBLIC_URL.replace(/\/+$/, '')}${this.env.API_PREFIX}/ingest/events`,
    };
  }

  async revokeApiKey(customerId: string, keyId: string) {
    const prisma = this.getPrisma();
    const existing = await prisma.workspaceApiKey.findFirst({
      where: { id: keyId, customerId },
      select: { id: true },
    });
    if (!existing) throw new NotFoundError('API key not found');

    return prisma.workspaceApiKey.update({
      where: { id: existing.id },
      data: { revokedAt: new Date() },
      select: {
        id: true,
        name: true,
        keyPrefix: true,
        revokedAt: true,
      },
    });
  }

  async authenticateApiKey(rawKey: string | undefined) {
    if (!rawKey || !rawKey.trim()) {
      throw new UnauthorizedError('Missing x-api-key or Bearer API key');
    }
    const prisma = this.getPrisma();
    const keyHash = hashApiKey(rawKey.trim());
    const keyRecord = await prisma.workspaceApiKey.findUnique({
      where: { keyHash },
    });

    if (!keyRecord || keyRecord.revokedAt) {
      throw new UnauthorizedError('Invalid or revoked API key');
    }

    await prisma.workspaceApiKey
      .update({
        where: { id: keyRecord.id },
        data: { lastUsedAt: new Date() },
      })
      .catch(() => {});

    return keyRecord;
  }

  private async upsertContactAndLead(params: {
    customerId: string;
    name: string;
    phone: string;
    email?: string | null;
    source: string;
    dateOfBirth?: Date | null;
    label?: string | null;
    triggerLeadAutomation?: boolean;
  }) {
    const prisma = this.getPrisma();
    const normalizedPhone = normalizePhoneE164(params.phone);
    if (!normalizedPhone) {
      throw new BadRequestError('Valid phone number is required');
    }

    let contact = await prisma.contact.findFirst({
      where: { customerId: params.customerId, phone: normalizedPhone, deletedAt: null },
    });

    if (contact) {
      contact = await prisma.contact.update({
        where: { id: contact.id },
        data: {
          name: params.name || contact.name,
          ...(params.email ? { email: params.email } : {}),
          ...(params.dateOfBirth ? { dateOfBirth: params.dateOfBirth } : {}),
          ...(params.label ? { label: params.label } : {}),
        },
      });
    } else {
      contact = await prisma.contact.create({
        data: {
          customerId: params.customerId,
          name: params.name,
          phone: normalizedPhone,
          email: params.email ?? null,
          channel: 'WhatsApp',
          source: params.source,
          label: params.label ?? null,
          consentStatus: 'Opted_In',
          dateOfBirth: params.dateOfBirth ?? null,
          customerSince: new Date(),
        },
      });
    }

    let lead = await prisma.lead.findFirst({
      where: { customerId: params.customerId, phone: normalizedPhone, deletedAt: null },
    });
    let leadCreated = false;

    if (!lead) {
      lead = await prisma.lead.create({
        data: {
          customerId: params.customerId,
          name: params.name,
          phone: normalizedPhone,
          email: params.email ?? null,
          source: params.source,
          stage: 'New',
          consentStatus: 'Opted_In',
          consentDate: new Date(),
        },
      });
      leadCreated = true;

      if (!contact.leadId) {
        await prisma.contact
          .update({
            where: { id: contact.id },
            data: { leadId: lead.id },
          })
          .catch(() => {});
      }

      if (params.triggerLeadAutomation) {
        await this.automationsService
          .fireEventTrigger({
            customerId: params.customerId,
            eventType: 'lead.created',
            recipientName: lead.name,
            recipientPhone: lead.phone,
            duplicateKey: `lead.created:${lead.id}`,
            variables: { name: lead.name, source: params.source },
          })
          .catch(() => {});
      }
    }

    return { contact, lead, leadCreated };
  }

  async processInboundEvent(params: {
    customerId: string;
    integrationId?: string | null;
    dto: InboundEventDto;
  }) {
    const prisma = this.getPrisma();
    const { customerId, dto } = params;
    const effectiveIntegrationId = dto.integrationId ?? params.integrationId ?? null;

    // 1. Duplicate event prevention
    const existingReceipt = await prisma.inboundEventReceipt.findUnique({
      where: {
        customerId_externalEventId: {
          customerId,
          externalEventId: dto.externalEventId,
        },
      },
    });

    if (existingReceipt) {
      return {
        duplicate: true,
        externalEventId: dto.externalEventId,
        eventType: dto.eventType,
        receiptId: existingReceipt.id,
        previousSummary: existingReceipt.responseSummary,
      };
    }

    // 2. Resolve integration config & field mappings
    const integration = effectiveIntegrationId
      ? await prisma.externalIntegration.findFirst({
          where: { id: effectiveIntegrationId, customerId, deletedAt: null },
        })
      : await prisma.externalIntegration.findFirst({
          where: { customerId, enabled: true, deletedAt: null },
          orderBy: { updatedAt: 'desc' },
        });

    const mapped = applyFieldMapping(dto.data, integration?.mappings);
    const sourceLabel = integration?.softwareName || 'External Software API';

    const name = String(
      mapped.name ?? mapped.customerName ?? mapped.clientName ?? 'Customer'
    ).trim();
    const rawPhone = String(mapped.phone ?? mapped.whatsapp ?? mapped.mobile ?? '').trim();
    const email = typeof mapped.email === 'string' && mapped.email.trim() ? mapped.email.trim() : null;

    const dobRaw = mapped.dateOfBirth ?? mapped.dob;
    const parsedDob =
      typeof dobRaw === 'string' && dobRaw.trim() && !Number.isNaN(new Date(dobRaw).getTime())
        ? new Date(dobRaw)
        : null;

    const payloadHash = crypto
      .createHash('sha256')
      .update(JSON.stringify(dto))
      .digest('hex');

    try {
      const { contact, lead, leadCreated } = await this.upsertContactAndLead({
        customerId,
        name,
        phone: rawPhone,
        email,
        source: sourceLabel,
        dateOfBirth: parsedDob,
        label: typeof mapped.label === 'string' ? mapped.label : null,
        triggerLeadAutomation:
          dto.eventType === 'lead.created' || dto.eventType === 'customer.upsert',
      });

      let eventSummary: Record<string, unknown> = {
        contactId: contact.id,
        leadId: lead.id,
        leadCreated,
      };

      if (dto.eventType === 'appointment.booked') {
        const scheduledDate = String(mapped.scheduledDate ?? mapped.date ?? '').trim();
        const scheduledTime = String(mapped.scheduledTime ?? mapped.time ?? '09:00').trim();
        const appointmentType = String(
          mapped.appointmentType ?? mapped.service ?? 'Consultation'
        ).trim();
        const externalAppointmentId = mapped.externalAppointmentId
          ? String(mapped.externalAppointmentId)
          : mapped.appointmentId
          ? String(mapped.appointmentId)
          : dto.externalEventId;

        if (!scheduledDate) {
          throw new BadRequestError('scheduledDate is required for appointment.booked');
        }

        const appointment = await prisma.appointment.create({
          data: {
            customerId,
            contactId: contact.id,
            externalAppointmentId,
            customerName: contact.name,
            phone: contact.phone,
            appointmentType,
            counselorName:
              typeof mapped.counselorName === 'string' ? mapped.counselorName : null,
            scheduledDate,
            scheduledTime,
            timezone: typeof mapped.timezone === 'string' ? mapped.timezone : null,
            source: sourceLabel,
            status: 'Scheduled',
            notes: typeof mapped.notes === 'string' ? mapped.notes : null,
          },
        });

        await this.automationsService.handleAppointmentBooked(appointment).catch(() => {});
        eventSummary = { ...eventSummary, appointmentId: appointment.id, status: appointment.status };
      } else if (dto.eventType === 'appointment.rescheduled') {
        const scheduledDate = String(mapped.scheduledDate ?? mapped.date ?? '').trim();
        const scheduledTime = String(mapped.scheduledTime ?? mapped.time ?? '09:00').trim();
        const externalApptId = mapped.externalAppointmentId
          ? String(mapped.externalAppointmentId)
          : mapped.appointmentId
          ? String(mapped.appointmentId)
          : null;

        if (!scheduledDate) {
          throw new BadRequestError('scheduledDate is required for appointment.rescheduled');
        }

        const existingAppt = externalApptId
          ? await prisma.appointment.findFirst({
              where: {
                customerId,
                OR: [{ id: externalApptId }, { externalAppointmentId: externalApptId }],
              },
            })
          : await prisma.appointment.findFirst({
              where: { customerId, phone: contact.phone, status: { not: 'Cancelled' } },
              orderBy: { createdAt: 'desc' },
            });

        if (!existingAppt) {
          throw new NotFoundError('Appointment to reschedule was not found');
        }

        const updatedAppt = await prisma.appointment.update({
          where: { id: existingAppt.id },
          data: {
            scheduledDate,
            scheduledTime,
            status: 'Rescheduled',
          },
        });

        const reminderSync = await this.automationsService
          .handleAppointmentRescheduled(updatedAppt)
          .catch(() => ({ cancelledPrevious: 0, scheduledNext: 0 }));

        eventSummary = {
          ...eventSummary,
          appointmentId: updatedAppt.id,
          status: updatedAppt.status,
          ...reminderSync,
        };
      } else if (dto.eventType === 'appointment.cancelled') {
        const externalApptId = mapped.externalAppointmentId
          ? String(mapped.externalAppointmentId)
          : mapped.appointmentId
          ? String(mapped.appointmentId)
          : null;

        const existingAppt = externalApptId
          ? await prisma.appointment.findFirst({
              where: {
                customerId,
                OR: [{ id: externalApptId }, { externalAppointmentId: externalApptId }],
              },
            })
          : await prisma.appointment.findFirst({
              where: { customerId, phone: contact.phone, status: { not: 'Cancelled' } },
              orderBy: { createdAt: 'desc' },
            });

        if (!existingAppt) {
          throw new NotFoundError('Appointment to cancel was not found');
        }

        const cancelledAppt = await prisma.appointment.update({
          where: { id: existingAppt.id },
          data: { status: 'Cancelled' },
        });

        const cancelSync = await this.automationsService
          .handleAppointmentCancelled(cancelledAppt)
          .catch(() => ({ cancelledPrevious: 0 }));

        eventSummary = {
          ...eventSummary,
          appointmentId: cancelledAppt.id,
          status: cancelledAppt.status,
          ...cancelSync,
        };
      } else if (dto.eventType === 'payment.due' || dto.eventType === 'payment.received') {
        const invoiceNumber = String(
          mapped.invoiceNumber ?? mapped.invoiceId ?? `INV-${dto.externalEventId}`
        ).trim();
        const totalAmount = Number(mapped.totalAmount ?? mapped.amount ?? 0);
        const paidAmountInput = Number(
          mapped.paidAmount ?? (dto.eventType === 'payment.received' ? totalAmount : 0)
        );
        const currency = String(mapped.currency ?? 'INR').trim().toUpperCase();
        const dueDateVal =
          mapped.dueDate && !Number.isNaN(new Date(String(mapped.dueDate)).getTime())
            ? new Date(String(mapped.dueDate))
            : new Date();

        if (!Number.isFinite(totalAmount) || totalAmount <= 0) {
          throw new BadRequestError('Positive totalAmount or amount is required for payment events');
        }

        const existingInvoice = await prisma.paymentInvoice.findUnique({
          where: { customerId_invoiceNumber: { customerId, invoiceNumber } },
        });

        const finalTotal = existingInvoice ? Number(existingInvoice.totalAmount) : totalAmount;
        const finalPaid = existingInvoice
          ? Math.min(
              finalTotal,
              dto.eventType === 'payment.received'
                ? Number(existingInvoice.paidAmount) + paidAmountInput
                : Number(existingInvoice.paidAmount)
            )
          : Math.min(finalTotal, paidAmountInput);
        const outstanding = Math.max(0, Number((finalTotal - finalPaid).toFixed(4)));
        const invStatus =
          outstanding === 0 ? 'Paid' : finalPaid > 0 ? 'Partially_Paid' : 'Pending';

        const invoice = existingInvoice
          ? await prisma.paymentInvoice.update({
              where: { id: existingInvoice.id },
              data: {
                paidAmount: finalPaid.toFixed(4),
                outstandingAmount: outstanding.toFixed(4),
                status: invStatus,
              },
            })
          : await prisma.paymentInvoice.create({
              data: {
                customerId,
                contactId: contact.id,
                invoiceNumber,
                clientName: contact.name,
                phone: contact.phone,
                email: contact.email,
                totalAmount: finalTotal.toFixed(4),
                paidAmount: finalPaid.toFixed(4),
                outstandingAmount: outstanding.toFixed(4),
                currency,
                dueDate: dueDateVal,
                status: invStatus,
                sourceId: integration?.id ?? null,
              },
            });

        await this.automationsService
          .handlePaymentEvent({
            customerId,
            invoiceId: invoice.id,
            invoiceNumber: invoice.invoiceNumber,
            clientName: invoice.clientName,
            phone: invoice.phone,
            eventType: dto.eventType,
            amount: dto.eventType === 'payment.received' ? paidAmountInput : outstanding,
            currency: invoice.currency,
            dueDate: invoice.dueDate,
          })
          .catch(() => {});

        eventSummary = {
          ...eventSummary,
          invoiceId: invoice.id,
          invoiceNumber: invoice.invoiceNumber,
          status: invoice.status,
        };
      }

      const receipt = await prisma.inboundEventReceipt.create({
        data: {
          customerId,
          integrationId: integration?.id ?? null,
          externalEventId: dto.externalEventId,
          eventType: dto.eventType,
          status: 'Success',
          payloadHash,
          responseSummary: eventSummary as Prisma.InputJsonValue,
        },
      });

      if (integration) {
        await prisma.externalIntegration.update({
          where: { id: integration.id },
          data: { lastSyncAt: new Date(), lastSyncStatus: 'Success' },
        });
        await prisma.externalSyncLog.create({
          data: {
            customerId,
            integrationId: integration.id,
            action: dto.eventType,
            recordsProcessed: 1,
            successRecords: 1,
            failedRecords: 0,
            status: 'Success',
            message: `Processed ${dto.eventType} (${dto.externalEventId})`,
          },
        });
      }

      return {
        duplicate: false,
        externalEventId: dto.externalEventId,
        eventType: dto.eventType,
        receiptId: receipt.id,
        summary: eventSummary,
      };
    } catch (err) {
      if (integration) {
        await prisma.externalSyncLog
          .create({
            data: {
              customerId,
              integrationId: integration.id,
              action: dto.eventType,
              recordsProcessed: 1,
              successRecords: 0,
              failedRecords: 1,
              status: 'Failed',
              message: err instanceof Error ? err.message.slice(0, 500) : 'Inbound event failed',
            },
          })
          .catch(() => {});
      }
      throw err;
    }
  }

  async ingestGoogleAdsWebhook(
    customerId: string,
    payload: z.infer<typeof googleAdsLeadWebhookDtoSchema>
  ) {
    const prisma = this.getPrisma();
    const googleAdsSource =
      typeof (prisma as unknown as { leadSource?: { findUnique?: unknown } }).leadSource
        ?.findUnique === 'function'
        ? await prisma.leadSource.findUnique({
            where: { customerId_sourceKey: { customerId, sourceKey: 'google_ads' } },
          })
        : null;

    let expectedKey: string | null = null;
    if (googleAdsSource?.credentialsEncrypted && typeof googleAdsSource.credentialsEncrypted === 'object') {
      const cipher = (googleAdsSource.credentialsEncrypted as { encrypted?: unknown }).encrypted;
      if (typeof cipher === 'string' && cipher) {
        try {
          const parsed = JSON.parse(decryptSecret(cipher, this.env)) as { webhookKey?: string };
          expectedKey = parsed.webhookKey || null;
        } catch {
          expectedKey = null;
        }
      }
    }

    if (!expectedKey) {
      throw new ForbiddenError(
        'Google Ads webhook secret key is not configured for this workspace'
      );
    }
    if (payload.google_key !== expectedKey) {
      throw new UnauthorizedError('Invalid Google Ads webhook key');
    }

    const columns = payload.user_column_data ?? [];
    const lookup = (keys: string[]) => {
      const found = columns.find((c) => {
        const cid = (c.column_id || c.column_name || '').toLowerCase();
        return keys.some((k) => cid.includes(k));
      });
      return found?.string_value?.trim();
    };

    const name = payload.name?.trim() || lookup(['name', 'full_name']) || 'Google Ads Lead';
    const rawPhone = payload.phone?.trim() || lookup(['phone', 'mobile']) || '';
    const email = payload.email?.trim() || lookup(['email']) || null;

    if (!rawPhone) {
      throw new BadRequestError('Google Ads payload missing phone number');
    }

    const result = await this.upsertContactAndLead({
      customerId,
      name,
      phone: rawPhone,
      email,
      source: 'Google Ads',
      triggerLeadAutomation: true,
    });

    await prisma.leadSource
      .upsert({
        where: { customerId_sourceKey: { customerId, sourceKey: 'google_ads' } },
        update: {
          receivedCount: { increment: result.leadCreated ? 1 : 0 },
          lastSyncAt: new Date(),
          lastTestStatus: 'Success',
          connected: true,
        },
        create: {
          customerId,
          sourceKey: 'google_ads',
          name: 'Google Ads',
          connected: true,
          enabled: true,
          receivedCount: result.leadCreated ? 1 : 0,
          lastSyncAt: new Date(),
          lastTestStatus: 'Success',
        },
      })
      .catch(() => {});

    return {
      source: 'Google Ads',
      leadId: result.lead.id,
      contactId: result.contact.id,
      leadCreated: result.leadCreated,
    };
  }
}

