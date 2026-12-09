import test from 'node:test';
import assert from 'node:assert/strict';
import {
    filterVisibleLeadSources,
    normalizeLeadSourcesAndHandoff,
} from '../src/lib/leadSourceUtils.js';

const MOCK_SOURCES = [
    { id: 'meta_ads', name: 'Meta Ads (Facebook & Instagram)', fieldMapping: { full_name: 'name' } },
    { id: 'google_ads', name: 'Google Ads Lead Forms', fieldMapping: { FULL_NAME: 'name' } },
    { id: 'google_sheets', name: 'Google Sheets', fieldMapping: {} },
    { id: 'website_forms', name: 'Website Forms', fieldMapping: {} },
];

const DEFAULT_AUTOMATION = {
    enabled: false,
    triggerEvent: 'On New Lead Arrival',
    defaultAssigneeId: '',
};

test('excludes automation_handoff and website_forms from normal Lead Sources and visibleSources', () => {
    const apiRows = [
        {
            id: 'uuid-1',
            sourceKey: 'meta_ads',
            name: 'Meta Ads',
            connected: true,
            enabled: true,
            hasCredentials: true,
        },
        {
            id: 'uuid-handoff',
            sourceKey: 'automation_handoff',
            name: 'Lead Automation Handoff',
            connected: true,
            enabled: true,
            metadata: {
                enabled: true,
                triggerEvent: 'Qualified Leads Only',
                defaultAssigneeId: 'agent-123',
            },
        },
    ];

    const { items } = normalizeLeadSourcesAndHandoff(apiRows, MOCK_SOURCES, DEFAULT_AUTOMATION);
    assert.equal(items.some((s) => s.id === 'automation_handoff' || s.sourceKey === 'automation_handoff'), false);
    assert.equal(items.some((s) => s.id === 'website_forms'), false);

    const visible = filterVisibleLeadSources([
        ...items,
        { id: 'automation_handoff', sourceKey: 'automation_handoff', name: 'Lead Automation Handoff' },
    ]);
    assert.equal(visible.some((s) => s.id === 'automation_handoff' || s.sourceKey === 'automation_handoff'), false);
    assert.equal(visible.find((s) => s.id === 'meta_ads')?.connected, true);
});

test('hydrates leadAutomationConfig from automation_handoff metadata after reload', () => {
    const apiRows = [
        {
            id: 'uuid-handoff',
            sourceKey: 'automation_handoff',
            enabled: true,
            metadata: {
                enabled: true,
                triggerEvent: 'Ad Sources Only',
                defaultAssigneeId: 'agent-99',
            },
        },
    ];

    const { hydratedAutomationConfig } = normalizeLeadSourcesAndHandoff(
        apiRows,
        MOCK_SOURCES,
        DEFAULT_AUTOMATION
    );
    assert.deepEqual(hydratedAutomationConfig, {
        enabled: true,
        triggerEvent: 'Ad Sources Only',
        defaultAssigneeId: 'agent-99',
    });
});

test('handles missing automation_handoff record safely without leaking another tenant config', () => {
    const apiRowsTenantB = [
        {
            id: 'uuid-gs',
            sourceKey: 'google_sheets',
            connected: true,
            enabled: true,
        },
    ];

    const { items, hydratedAutomationConfig } = normalizeLeadSourcesAndHandoff(
        apiRowsTenantB,
        MOCK_SOURCES,
        DEFAULT_AUTOMATION
    );
    assert.deepEqual(hydratedAutomationConfig, DEFAULT_AUTOMATION);
    assert.equal(items.find((s) => s.id === 'google_sheets')?.connected, true);
    assert.equal(items.find((s) => s.id === 'meta_ads')?.connected, false);
});

