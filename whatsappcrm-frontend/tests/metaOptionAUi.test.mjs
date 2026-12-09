import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

test('WhatsAppConnectModal.jsx keeps manual System User fallback collapsed by default and hides manual submit button in primary Embedded Signup flow', () => {
    const modalSource = fs.readFileSync(
        path.resolve(process.cwd(), 'src/components/whatsapp/WhatsAppConnectModal.jsx'),
        'utf8'
    );

    assert.match(modalSource, /const \[showManualFallback, setShowManualFallback\] = useState\(false\);/);
    assert.doesNotMatch(modalSource, /useState\(!isMetaEmbeddedSignupConfigured\(\)\)/);
    assert.match(modalSource, /\{\(!apiMode \|\| showManualFallback\) && \(\s*<button[\s\S]*?onClick=\{handleConnect\}/);
    assert.match(modalSource, /Connect with Meta \(Embedded Signup\)/);
});

test('Settings.jsx renders Super Admin Central Meta Developer App (Option A) status card without exposing secrets', () => {
    const settingsSource = fs.readFileSync(
        path.resolve(process.cwd(), 'src/pages/Settings.jsx'),
        'utf8'
    );

    assert.match(settingsSource, /api\.get\('\/settings\/meta-status'\)/);
    assert.match(settingsSource, /Central Meta Developer App \(Option A\)/);
    assert.match(settingsSource, /META_APP_SECRET/);
    assert.match(settingsSource, /Central Meta Webhook Callback URL/);
});

