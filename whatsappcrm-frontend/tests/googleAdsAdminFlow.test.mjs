import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

test('useStore.js exposes fetchGoogleAdsWebhookConfig and regenerateGoogleAdsWebhookKey', () => {
    const storeSource = fs.readFileSync(
        path.resolve(process.cwd(), 'src/store/useStore.js'),
        'utf8'
    );
    assert.match(storeSource, /fetchGoogleAdsWebhookConfig:\s*async/);
    assert.match(storeSource, /\/lead-sources\/google-ads\/webhook-config/);
    assert.match(storeSource, /regenerateGoogleAdsWebhookKey:\s*async/);
    assert.match(storeSource, /\/lead-sources\/google-ads\/regenerate-key/);
});

test('LeadSourceHub.jsx displays read-only CRM Webhook URL and Unique Google Key with copy, setup guide, and regenerate warning', () => {
    const hubSource = fs.readFileSync(
        path.resolve(process.cwd(), 'src/components/crm/LeadSourceHub.jsx'),
        'utf8'
    );
    assert.match(hubSource, /fetchGoogleAdsWebhookConfig\(targetCustomerId\)/);
    assert.match(hubSource, /CRM Webhook URL \(Copy into Google Ads\)/);
    assert.match(hubSource, /Unique Google Key \(google_key\)/);
    assert.match(hubSource, /Google Ads Lead Form Webhook Setup/);
    assert.match(hubSource, /regenerateGoogleAdsWebhookKey\(targetCustomerId\)/);
    assert.match(hubSource, /Regenerating the Google Key will immediately invalidate the previous key/);
    assert.doesNotMatch(hubSource, /Enter exact google_key configured in Google Ads Lead Form/);
});

