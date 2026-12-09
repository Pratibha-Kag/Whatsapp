import type { PrismaClient } from '@prisma/client';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../src/app';
import { ACTIVE_ROLES, DASHBOARD_TIERS } from '../../src/common/constants/roles';
import { signAccessToken } from '../../src/common/utils/jwt';
import { parseEnv } from '../../src/config/env';

const SECRET_APP_SECRET = 'super_secret_meta_app_secret_123456';
const SECRET_VERIFY_TOKEN = 'super_secret_verify_token_123456';

const testEnv = parseEnv({
  NODE_ENV: 'test',
  LOG_LEVEL: 'silent',
  API_PREFIX: '/api/v1',
  APP_PUBLIC_URL: 'https://crm.example.com',
  CORS_ORIGINS: 'http://localhost:5173',
  JWT_ACCESS_SECRET: 'test-access-secret-with-at-least-32-characters',
  JWT_REFRESH_SECRET: 'test-refresh-secret-with-at-least-32-characters',
  ENCRYPTION_KEY: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
  META_APP_ID: '123456789012345',
  META_APP_SECRET: SECRET_APP_SECRET,
  META_WEBHOOK_VERIFY_TOKEN: SECRET_VERIFY_TOKEN,
  META_EMBEDDED_SIGNUP_CONFIG_ID: '987654321098765',
});

const mockPrisma = {} as unknown as PrismaClient;

function makeToken(
  sub: string,
  role: (typeof ACTIVE_ROLES)[keyof typeof ACTIVE_ROLES],
  tier: (typeof DASHBOARD_TIERS)[keyof typeof DASHBOARD_TIERS],
  customerId: string | null = null
) {
  return signAccessToken(
    { sub, customerId, role, dashboardTier: tier, email: `${sub}@test.local` },
    testEnv
  );
}

describe('Meta Option A — Super Admin Central App Status', () => {
  it('allows SUPER_ADMIN to inspect non-secret Meta status and blocks CUSTOMER_ADMIN and AGENT', async () => {
    const app = createApp({ env: testEnv, getPrisma: () => mockPrisma });

    const superToken = makeToken(
      'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      ACTIVE_ROLES.SUPER_ADMIN,
      DASHBOARD_TIERS.SUPER_ADMIN,
      null
    );
    const adminToken = makeToken(
      'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      ACTIVE_ROLES.CUSTOMER_ADMIN,
      DASHBOARD_TIERS.CUSTOMER_ADMIN,
      '11111111-1111-4111-8111-111111111111'
    );
    const agentToken = makeToken(
      'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
      ACTIVE_ROLES.AGENT,
      DASHBOARD_TIERS.AGENT,
      '11111111-1111-4111-8111-111111111111'
    );

    const adminRes = await request(app)
      .get('/api/v1/settings/meta-status')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(adminRes.status).toBe(403);

    const agentRes = await request(app)
      .get('/api/v1/settings/meta-status')
      .set('Authorization', `Bearer ${agentToken}`);
    expect(agentRes.status).toBe(403);

    const superRes = await request(app)
      .get('/api/v1/settings/meta-status')
      .set('Authorization', `Bearer ${superToken}`);
    expect(superRes.status).toBe(200);
    expect(superRes.body.data).toEqual({
      architecture: 'OPTION_A_CENTRAL_APP',
      metaAppIdConfigured: true,
      metaAppSecretConfigured: true,
      metaWebhookVerifyTokenConfigured: true,
      metaEmbeddedSignupConfigIdConfigured: true,
      metaOAuthRedirectUriConfigured: false,
      metaGraphApiVersion: 'v21.0',
      webhookCallbackUrl: 'https://crm.example.com/api/v1/webhooks/meta',
      readyForEmbeddedSignup: true,
      readyForLeadAdsAndInstagram: true,
    });

    const serialized = JSON.stringify(superRes.body);
    expect(serialized).not.toContain(SECRET_APP_SECRET);
    expect(serialized).not.toContain(SECRET_VERIFY_TOKEN);
  });
});
