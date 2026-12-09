import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

test('WhatsAppConnectModal.jsx keeps manual System User fallback collapsed by default', () => {
    const modalSource = fs.readFileSync(
        path.resolve(process.cwd(), 'src/components/whatsapp/WhatsAppConnectModal.jsx'),
        'utf8'
    );

    assert.match(modalSource, /const \[showManualFallback, setShowManualFallback\] = useState\(false\)/);
    assert.doesNotMatch(modalSource, /useState\(!isMetaEmbeddedSignupConfigured\(\)\)/);
    assert.match(modalSource, /Advanced: Manual System User Fallback \(Exceptional Setup\)/);
    assert.match(modalSource, /\{\(!apiMode \|\| showManualFallback\) && \(/);
});

test('Settings.jsx renders Super Admin-only Central Meta Developer App (Option A) status panel', () => {
    const settingsSource = fs.readFileSync(
        path.resolve(process.cwd(), 'src/pages/Settings.jsx'),
        'utf8'
    );

    assert.match(settingsSource, /apiRequest\('\/settings\/meta-status'\)/);
    assert.match(settingsSource, /Central Meta Developer App \(Option A\)/);
    assert.match(settingsSource, /\{isSuperAdmin && \(/);
});
