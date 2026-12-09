import crypto from 'node:crypto';
import type { PrismaClient } from '@prisma/client';
import { ForbiddenError, UnauthorizedError } from '../../common/errors/AppError';
import { getPrismaClient } from '../../config/database';
import { getEnv, type AppEnv } from '../../config/env';
import { realtimeEmitter } from '../../realtime/socket';

export interface InboundMessageHookPayload {
  customerId: string;
  conversationId: string;
  fromPhone: string;
  bodyText: string;
  messageType: string;
  aiPaused: boolean;
  optedOut: boolean;
}

export interface MetaLeadGenHookPayload {
  pageId?: string;
  adId?: string;
  formId?: string;
  leadgenId: string;
}

export interface InstagramCommentHookPayload {
  igAccountId: string;
  commentId: string;
  mediaId?: string;
  commenterUsername?: string;
  text: string;
}

interface MetaWebhookPayload {
  object?: string;
  entry?: Array<{
    id?: string;
    changes?: Array<{
      field?: string;
      value?: {
        id?: string;
        text?: string;
        from?: { id?: string; username?: string };
        media?: { id?: string };
        metadata?: { phone_number_id?: string };
        messages?: Array<{
          id?: string;
          from?: string;
          type?: string;
          text?: { body?: string };
        }>;
        statuses?: Array<{
          id?: string;
          status?: string;
          errors?: Array<{ title?: string; message?: string }>;
        }>;
        leadgen_id?: string;
        form_id?: string;
        ad_id?: string;
        page_id?: string;
      };
    }>;
  }>;
}

const OPT_OUT_KEYWORDS = new Set(['STOP', 'UNSUBSCRIBE', 'OPTOUT', 'OPT OUT']);
const OPT_IN_KEYWORDS = new Set(['START', 'UNSTOP', 'SUBSCRIBE']);

export class WebhooksService {
  private onInboundMessage?: (payload: InboundMessageHookPayload) => Promise<void>;
  private onMetaLeadGen?: (payload: MetaLeadGenHookPayload) => Promise<void>;
  private onInstagramComment?: (payload: InstagramCommentHookPayload) => Promise<void>;

  constructor(
    private readonly getPrisma: () => PrismaClient = getPrismaClient,
    private readonly env: AppEnv = getEnv()
  ) {}

  setInboundMessageHandler(
    handler: (payload: InboundMessageHookPayload) => Promise<void>
  ): void {
    this.onInboundMessage = handler;
  }

  setMetaLeadGenHandler(handler: (payload: MetaLeadGenHookPayload) => Promise<void>): void {
    this.onMetaLeadGen = handler;
  }

  setInstagramCommentHandler(
    handler: (payload: InstagramCommentHookPayload) => Promise<void>
  ): void {
    this.onInstagramComment = handler;
  }

  verifyChallenge(
    mode: string | undefined,
    verifyToken: string | undefined,
    challenge: string | undefined
  ): string {
    const expected = this.env.META_WEBHOOK_VERIFY_TOKEN;
    if (mode !== 'subscribe' || !expected || !verifyToken || !challenge) {
      throw new ForbiddenError('Webhook verification failed');
    }

    const expectedBuf = Buffer.from(expected, 'utf8');
    const providedBuf = Buffer.from(verifyToken, 'utf8');
    if (
      expectedBuf.length !== providedBuf.length ||
      !crypto.timingSafeEqual(expectedBuf, providedBuf)
    ) {
      throw new ForbiddenError('Invalid webhook verify token');
    }

    return challenge;
  }

  verifySignature(rawBody: Buffer | string, signatureHeader: string | undefined): void {
    const secret = this.env.META_APP_SECRET;
    if (!secret) {
      if (this.env.NODE_ENV === 'production') {
        throw new ForbiddenError('META_APP_SECRET is not configured');
      }
      return;
    }

    if (!signatureHeader || !signatureHeader.startsWith('sha256=')) {
      throw new UnauthorizedError('Missing or malformed X-Hub-Signature-256 header');
    }

    const providedHex = signatureHeader.slice(7).trim();
    const expectedHex = crypto.createHmac('sha256', secret).update(rawBody).digest('hex');

    const expectedBuf = Buffer.from(expectedHex, 'utf8');
    const providedBuf = Buffer.from(providedHex, 'utf8');

    if (
      expectedBuf.length !== providedBuf.length ||
      !crypto.timingSafeEqual(expectedBuf, providedBuf)
    ) {
      throw new UnauthorizedError('Invalid X-Hub-Signature-256 signature');
    }
  }

  async processMetaWebhook(payload: MetaWebhookPayload) {
    const prisma = this.getPrisma();
    let processedMessages = 0;
    let processedStatuses = 0;
    let processedLeadGen = 0;
    let processedComments = 0;

    for (const entry of payload.entry ?? []) {
      for (const change of entry.changes ?? []) {
        const value = change.value;
        if (!value) continue;

        if (change.field === 'leadgen' && value.leadgen_id) {
          if (this.onMetaLeadGen) {
            await this.onMetaLeadGen({
              leadgenId: value.leadgen_id,
              formId: value.form_id,
              adId: value.ad_id,
              pageId: value.page_id ?? entry.id,
            });
          }
          processedLeadGen += 1;
          continue;
        }

        if (payload.object === 'instagram' && change.field === 'comments' && value.id && value.text) {
          if (this.onInstagramComment && entry.id) {
            await this.onInstagramComment({
              igAccountId: entry.id,
              commentId: value.id,
              mediaId: value.media?.id,
              commenterUsername: value.from?.username || value.from?.id || 'instagram_user',
              text: value.text,
            }).catch(() => {});
          }
          processedComments += 1;
          continue;
        }

        const phoneNumberId = value.metadata?.phone_number_id;
        const channelAccount = phoneNumberId
          ? await prisma.channelAccount.findFirst({
              where: { phoneNumberId, channelType: 'WhatsApp', status: 'connected' },
              orderBy: { updatedAt: 'desc' },
              select: { id: true, customerId: true },
            })
          : null;

        if (channelAccount && Array.isArray(value.messages)) {
          for (const msg of value.messages) {
            if (!msg.id || !msg.from) continue;

            const existingMsg = await prisma.message.findUnique({
              where: { externalMessageId: msg.id },
              select: { id: true },
            });
            if (existingMsg) continue;

            const bodyText = msg.text?.body || `[${msg.type || 'message'}]`;
            const normalizedUpper = bodyText.trim().toUpperCase();
            const isOptOut = OPT_OUT_KEYWORDS.has(normalizedUpper);
            const isOptIn = OPT_IN_KEYWORDS.has(normalizedUpper);
            const now = new Date();

            const conversation = await prisma.conversation.upsert({
              where: {
                customerId_channel_externalContactId: {
                  customerId: channelAccount.customerId,
                  channel: 'WhatsApp',
                  externalContactId: msg.from,
                },
              },
              update: {
                unreadCount: { increment: 1 },
                lastInboundAt: now,
                lastMessagePreview: bodyText.slice(0, 255),
                lastMessageAt: now,
                ...(isOptOut ? { optedOut: true } : isOptIn ? { optedOut: false } : {}),
              },
              create: {
                customerId: channelAccount.customerId,
                channelAccountId: channelAccount.id,
                channel: 'WhatsApp',
                externalContactId: msg.from,
                unreadCount: 1,
                lastInboundAt: now,
                lastMessagePreview: bodyText.slice(0, 255),
                lastMessageAt: now,
                optedOut: isOptOut,
              },
            });

            if (
              (isOptOut || isOptIn) &&
              typeof (prisma as unknown as { contact?: unknown }).contact === 'object'
            ) {
              await prisma.contact
                .updateMany({
                  where: {
                    customerId: channelAccount.customerId,
                    phone: { contains: msg.from.slice(-9) },
                    deletedAt: null,
                  },
                  data: { consentStatus: isOptOut ? 'Opted_Out' : 'Opted_In' },
                })
                .catch(() => {});
            }

            const createdMsg = await prisma.message.create({
              data: {
                customerId: channelAccount.customerId,
                conversationId: conversation.id,
                senderType: 'Customer',
                externalMessageId: msg.id,
                messageType: msg.type === 'image' || msg.type === 'document' ? msg.type : 'text',
                body: bodyText,
                status: 'delivered',
              },
            });

            realtimeEmitter.emitToTenant(
              channelAccount.customerId,
              'conversation:message',
              createdMsg
            );
            realtimeEmitter.emitToTenant(
              channelAccount.customerId,
              'conversation:updated',
              conversation
            );

            if (
              this.onInboundMessage &&
              !isOptOut &&
              msg.type === 'text' &&
              Boolean(msg.text?.body)
            ) {
              this.onInboundMessage({
                customerId: channelAccount.customerId,
                conversationId: conversation.id,
                fromPhone: msg.from,
                bodyText,
                messageType: msg.type,
                aiPaused: Boolean((conversation as { aiPaused?: boolean }).aiPaused),
                optedOut: Boolean((conversation as { optedOut?: boolean }).optedOut),
              }).catch(() => {});
            }

            processedMessages += 1;
          }
        }

        if (Array.isArray(value.statuses)) {
          for (const st of value.statuses) {
            if (!st.id || !st.status) continue;
            if (!['sent', 'delivered', 'read', 'failed'].includes(st.status)) continue;

            await prisma.message.updateMany({
              where: { externalMessageId: st.id },
              data: {
                status: st.status as 'sent' | 'delivered' | 'read' | 'failed',
                ...(st.status === 'failed' && st.errors?.[0]?.title
                  ? { errorReason: st.errors[0].title.slice(0, 255) }
                  : {}),
              },
            });

            if (
              typeof (prisma as unknown as { campaignRecipient?: unknown }).campaignRecipient ===
              'object'
            ) {
              const recipientStatus =
                st.status === 'read'
                  ? 'Read'
                  : st.status === 'delivered'
                  ? 'Delivered'
                  : st.status === 'failed'
                  ? 'Failed'
                  : 'Sent';
              await prisma.campaignRecipient
                .updateMany({
                  where: { externalMessageId: st.id },
                  data: {
                    status: recipientStatus,
                    ...(st.status === 'delivered' ? { deliveredAt: new Date() } : {}),
                    ...(st.status === 'read' ? { readAt: new Date() } : {}),
                    ...(st.status === 'failed' && st.errors?.[0]?.title
                      ? { errorReason: st.errors[0].title.slice(0, 255) }
                      : {}),
                  },
                })
                .catch(() => {});
            }

            if (channelAccount) {
              realtimeEmitter.emitToTenant(channelAccount.customerId, 'conversation:updated', {
                externalMessageId: st.id,
                status: st.status,
              });
            }
            processedStatuses += 1;
          }
        }
      }
    }

    return {
      received: true,
      processedMessages,
      processedStatuses,
      processedLeadGen,
      processedComments,
    };
  }
}
