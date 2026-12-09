import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

test('LeadSourceHub.jsx removes manual Meta Page ID and Access Token inputs and reuses Meta OAuth flow', () => {
    const hubSource = fs.readFileSync(
        path.resolve(process.cwd(), 'src/components/crm/LeadSourceHub.jsx'),
        'utf8'
    );

    assert.doesNotMatch(hubSource, /cred-meta-pageid/);
    assert.doesNotMatch(hubSource, /cred-meta-token/);
    assert.doesNotMatch(hubSource, /Page Leadgen Access Token/);

    assert.match(hubSource, /import\s*\{\s*isMetaAppConfigured,\s*launchMetaPagesLogin\s*\}\s*from\s*'\.\.\/\.\.\/lib\/metaSdk'/);
    assert.match(hubSource, /const loginRes = await launchMetaPagesLogin\(\)/);
    assert.match(hubSource, /await discoverMetaPages\(loginRes, targetCustomerId\)/);
    assert.match(hubSource, /id="select-meta-page"/);
    assert.match(hubSource, /await connectMetaPage\(\s*\{\s*userAccessToken:\s*metaOAuthToken,\s*pageId:\s*selectedMetaPageId\s*\},\s*targetCustomerId\s*\)/);
    assert.match(hubSource, /Connect with Meta/);
    assert.match(hubSource, /Reconnect with Meta/);
    assert.match(hubSource, /Disconnect/);
    assert.match(hubSource, /No Facebook Pages found for this Meta account\./);
    assert.match(hubSource, /Central Meta App ID \(VITE_META_APP_ID\) is not configured yet\./);
});

test('LeadSourceHub.jsx clears OAuth page selection state on workspace switch and preserves Google Ads flow', () => {
    const hubSource = fs.readFileSync(
        path.resolve(process.cwd(), 'src/components/crm/LeadSourceHub.jsx'),
        'utf8'
    );

    assert.match(hubSource, /useEffect\(\(\) => \{\s*setMetaOAuthToken\(''\);\s*setDiscoveredMetaPages\(\[\]\);\s*setSelectedMetaPageId\(''\);\s*\}, \[targetCustomerId\]\)/);
    assert.match(hubSource, /fetchGoogleAdsWebhookConfig\(targetCustomerId\)/);
    assert.match(hubSource, /regenerateGoogleAdsWebhookKey\(targetCustomerId\)/);
});

test('MetaAds.jsx has updated OAuth/webhook hint copy without manual token instructions', () => {
    const metaAdsSource = fs.readFileSync(
        path.resolve(process.cwd(), 'src/pages/MetaAds.jsx'),
        'utf8'
    );

    assert.doesNotMatch(metaAdsSource, /Configure Meta Lead Ads Page ID & Token in Lead Sources/);
    assert.doesNotMatch(metaAdsSource, /Configure Google Ads Webhook Key & Endpoint in Lead Sources/);
    assert.match(metaAdsSource, /Connect Facebook Page & Instagram via Meta OAuth in Lead Sources/);
    assert.match(metaAdsSource, /Copy CRM Webhook URL & Google Key from Lead Sources into Google Ads/);
});

