import { getEnv, type AppEnv } from '../../config/env';

export interface SendWhatsAppMessageParams {
  phoneNumberId: string;
  accessToken: string;
  to: string;
  type: 'text' | 'image' | 'document' | 'template';
  body?: string;
  mediaUrl?: string | null;
  templateName?: string;
  templateLanguage?: string;
  templateComponents?: unknown[];
}

export interface SubmitWhatsAppTemplateParams {
  wabaId: string;
  accessToken: string;
  name: string;
  category: 'MARKETING' | 'UTILITY' | 'AUTHENTICATION';
  language: string;
  components: unknown[];
}

export interface MetaTemplateSummary {
  id: string;
  name: string;
  language: string;
  status: string;
  category: string;
  rejected_reason?: string;
  components?: Array<{
    type: string;
    format?: string;
    text?: string;
    buttons?: unknown[];
  }>;
}

export class MetaGraphError extends Error {
  constructor(
    message: string,
    public readonly statusCode: number,
    public readonly metaCode?: number
  ) {
    super(message);
    this.name = 'MetaGraphError';
  }
}

export function normalizeWhatsAppRecipient(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  return digits;
}

export class MetaGraphClient {
  private readonly apiVersion: string;

  constructor(
    env: AppEnv = getEnv(),
    private readonly fetchImpl: typeof fetch = fetch
  ) {
    this.apiVersion = env.META_GRAPH_API_VERSION || 'v21.0';
  }

  private buildUrl(path: string): string {
    const cleanPath = path.startsWith('/') ? path : `/${path}`;
    return `https://graph.facebook.com/${this.apiVersion}${cleanPath}`;
  }

  private async requestJson<T>(
    url: string,
    accessToken: string,
    init: RequestInit = {}
  ): Promise<T> {
    const response = await this.fetchImpl(url, {
      ...init,
      signal: init.signal ?? AbortSignal.timeout(15000),
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
        ...(init.headers || {}),
      },
    });

    const data = (await response.json().catch(() => ({}))) as {
      error?: { message?: string; code?: number };
    } & T;

    if (!response.ok) {
      throw new MetaGraphError(
        data?.error?.message || `Meta Graph API error (${response.status})`,
        response.status,
        data?.error?.code
      );
    }

    return data;
  }

  async sendWhatsAppMessage(
    params: SendWhatsAppMessageParams
  ): Promise<{ externalMessageId: string; raw: unknown }> {
    const to = normalizeWhatsAppRecipient(params.to);
    if (!to) {
      throw new MetaGraphError('Invalid WhatsApp recipient phone number', 400);
    }

    let payload: Record<string, unknown>;

    if (params.type === 'template') {
      payload = {
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to,
        type: 'template',
        template: {
          name: params.templateName,
          language: { code: params.templateLanguage || 'en_US' },
          ...(Array.isArray(params.templateComponents) && params.templateComponents.length > 0
            ? { components: params.templateComponents }
            : {}),
        },
      };
    } else if (params.type === 'image' && params.mediaUrl) {
      payload = {
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to,
        type: 'image',
        image: {
          link: params.mediaUrl,
          ...(params.body ? { caption: params.body } : {}),
        },
      };
    } else if (params.type === 'document' && params.mediaUrl) {
      payload = {
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to,
        type: 'document',
        document: {
          link: params.mediaUrl,
          ...(params.body ? { caption: params.body } : {}),
        },
      };
    } else {
      payload = {
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to,
        type: 'text',
        text: {
          preview_url: false,
          body: params.body || '',
        },
      };
    }

    const res = await this.requestJson<{ messages?: Array<{ id?: string }> }>(
      this.buildUrl(`/${params.phoneNumberId}/messages`),
      params.accessToken,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    );

    const externalMessageId = res.messages?.[0]?.id;
    if (!externalMessageId) {
      throw new MetaGraphError('Meta Graph API did not return a message ID', 502);
    }

    return { externalMessageId, raw: res };
  }

  async submitWhatsAppTemplate(
    params: SubmitWhatsAppTemplateParams
  ): Promise<{ externalTemplateId: string; status: string }> {
    const res = await this.requestJson<{ id?: string; status?: string }>(
      this.buildUrl(`/${params.wabaId}/message_templates`),
      params.accessToken,
      {
        method: 'POST',
        body: JSON.stringify({
          name: params.name,
          category: params.category,
          language: params.language,
          components: params.components,
        }),
      }
    );

    if (!res.id) {
      throw new MetaGraphError('Meta Graph API did not return a template ID', 502);
    }

    return {
      externalTemplateId: res.id,
      status: res.status || 'PENDING',
    };
  }

  async listWhatsAppTemplates(params: {
    wabaId: string;
    accessToken: string;
  }): Promise<MetaTemplateSummary[]> {
    const res = await this.requestJson<{ data?: MetaTemplateSummary[] }>(
      this.buildUrl(
        `/${params.wabaId}/message_templates?fields=id,name,language,status,category,components,rejected_reason&limit=100`
      ),
      params.accessToken,
      { method: 'GET' }
    );
    return Array.isArray(res.data) ? res.data : [];
  }

  async fetchMetaLeadGenDetails(params: {
    leadgenId: string;
    accessToken: string;
  }): Promise<{
    id: string;
    created_time?: string;
    field_data?: Array<{ name: string; values: string[] }>;
  }> {
    return this.requestJson(
      this.buildUrl(`/${params.leadgenId}?fields=id,created_time,field_data,ad_id,form_id`),
      params.accessToken,
      { method: 'GET' }
    );
  }
}

