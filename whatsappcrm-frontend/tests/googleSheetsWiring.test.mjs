import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
    consumeGoogleSheetsOAuthCallback,
    mergeDetectedSheetHeaders,
    resolveGoogleSyncInterval,
} from '../src/lib/leadSourceUtils.js';

test('consumeGoogleSheetsOAuthCallback detects googleSheets=connected and strips only googleSheets param', () => {
    const res1 = consumeGoogleSheetsOAuthCallback('?googleSheets=connected');
    assert.deepEqual(res1, { connected: true, cleanedSearch: '' });

    const res2 = consumeGoogleSheetsOAuthCallback('?customerId=cust-1&googleSheets=connected&tab=mapping');
    assert.deepEqual(res2, { connected: true, cleanedSearch: '?customerId=cust-1&tab=mapping' });

    const res3 = consumeGoogleSheetsOAuthCallback('?customerId=cust-1');
    assert.deepEqual(res3, { connected: false, cleanedSearch: '?customerId=cust-1' });
});

test('mergeDetectedSheetHeaders auto-maps detected headers without overwriting existing mappings', () => {
    const existing = {
        'Full Name': 'custom_name_override',
    };
    const headers = ['Full Name', 'Phone Number', 'Email Address', 'Country', 'Lead Notes'];
    const merged = mergeDetectedSheetHeaders(existing, headers);

    assert.deepEqual(merged, {
        'Full Name': 'custom_name_override',
        'Phone Number': 'phone',
        'Email Address': 'email',
        Country: 'country',
        'Lead Notes': 'ignore',
    });
});

test('resolveGoogleSyncInterval supports 5, 15, 60 and defaults safely to 15', () => {
    assert.equal(resolveGoogleSyncInterval({ syncIntervalMinutes: 5 }), 5);
    assert.equal(resolveGoogleSyncInterval({ syncIntervalMinutes: '60' }), 60);
    assert.equal(resolveGoogleSyncInterval({ syncIntervalMinutes: 15 }), 15);
    assert.equal(resolveGoogleSyncInterval({ syncIntervalMinutes: 30 }), 15);
    assert.equal(resolveGoogleSyncInterval(null), 15);
    assert.equal(resolveGoogleSyncInterval({}), 15);
});

test('useStore.js merges and forwards updates.metadata in updateLeadSource without clobbering existing metadata', () => {
    const storeSource = fs.readFileSync(
        path.resolve(process.cwd(), 'src/store/useStore.js'),
        'utf8'
    );
    assert.match(storeSource, /const mergedMetadata = updates\.metadata !== undefined/);
    assert.match(storeSource, /\.\.\.\(mergedMetadata !== undefined \? \{ metadata: mergedMetadata \} : \{\}\)/);
    assert.match(storeSource, /metadata: updated\.metadata \?\? mergedMetadata \?\? existingSource\?\.metadata \?\? null/);
});

test('LeadSourceHub.jsx wires OAuth callback, tab header refresh, and syncIntervalMinutes metadata persistence', () => {
    const hubSource = fs.readFileSync(
        path.resolve(process.cwd(), 'src/components/crm/LeadSourceHub.jsx'),
        'utf8'
    );
    assert.match(hubSource, /consumeGoogleSheetsOAuthCallback\(window\.location\.search\)/);
    assert.match(hubSource, /window\.history\.replaceState/);
    assert.match(hubSource, /setGsSyncInterval\(resolveGoogleSyncInterval\(activeSource\.metadata\)\)/);
    assert.match(hubSource, /syncIntervalMinutes: gsSyncInterval/);
    assert.match(hubSource, /mergeDetectedSheetHeaders\(prev, meta\.headers\)/);
    assert.match(hubSource, /fetchGoogleSpreadsheetTabs\(\s*credentialsDraft\.spreadsheetId,\s*nextTab,\s*targetCustomerId\s*\)/);
});

