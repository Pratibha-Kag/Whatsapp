export function normalizeLeadSourcesAndHandoff(
    apiRows = [],
    mockSources = [],
    defaultAutomationConfig = { enabled: false, triggerEvent: 'On New Lead Arrival', defaultAssigneeId: '' }
) {
    const mappedApiItems = (Array.isArray(apiRows) ? apiRows : []).map((s) => ({
        ...s,
        id: s.sourceKey || s.id,
        config: {},
        hasCredentials: Boolean(s.hasCredentials),
        lastSync: s.lastSyncAt ? new Date(s.lastSyncAt).toLocaleString() : 'Never',
    }));

    const handoffRecord = mappedApiItems.find(
        (s) => s.sourceKey === 'automation_handoff' || s.id === 'automation_handoff'
    );

    const normalApiItems = mappedApiItems.filter(
        (s) => s.sourceKey !== 'automation_handoff' && s.id !== 'automation_handoff' && s.id !== 'website_forms'
    );

    const byId = new Map(normalApiItems.map((s) => [s.id, s]));
    const baseSkeletons = (Array.isArray(mockSources) ? mockSources : [])
        .filter((s) => s.id !== 'website_forms' && s.id !== 'automation_handoff')
        .map((src) => {
            const remote = byId.get(src.id);
            if (remote) {
                return {
                    ...src,
                    ...remote,
                    name: remote.name && !remote.name.includes('_') ? remote.name : src.name,
                    config: {},
                    fieldMapping: remote.fieldMapping || src.fieldMapping,
                };
            }
            return {
                ...src,
                connected: false,
                enabled: false,
                receivedCount: 0,
                lastSync: 'Never',
                lastTestStatus: 'Not configured',
                hasCredentials: false,
                config: {},
                fieldMapping: { ...(src.fieldMapping || {}) },
            };
        });

    normalApiItems.forEach((remote) => {
        if (!baseSkeletons.some((s) => s.id === remote.id)) {
            baseSkeletons.push(remote);
        }
    });

    const handoffMeta =
        handoffRecord?.metadata && typeof handoffRecord.metadata === 'object'
            ? handoffRecord.metadata
            : null;

    const hydratedAutomationConfig = handoffMeta
        ? {
              ...defaultAutomationConfig,
              ...handoffMeta,
              enabled:
                  handoffMeta.enabled !== undefined
                      ? Boolean(handoffMeta.enabled)
                      : Boolean(handoffRecord.enabled),
          }
        : { ...defaultAutomationConfig };

    return {
        items: baseSkeletons,
        hydratedAutomationConfig,
    };
}

export function filterVisibleLeadSources(sources = []) {
    return (Array.isArray(sources) ? sources : []).filter(
        (s) =>
            s &&
            s.id !== 'website_forms' &&
            s.id !== 'automation_handoff' &&
            s.sourceKey !== 'automation_handoff'
    );
}

