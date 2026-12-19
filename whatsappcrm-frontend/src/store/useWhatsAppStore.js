import { create } from 'zustand';
import { apiRequest, isApiAuthEnabled } from '../services/api';
import { 
    initialWhatsAppAccount, 
    initialWhatsAppConversations, 
    initialWhatsAppMessages 
} from '../mock/whatsapp/mockWhatsAppConversations';

const STORAGE_KEY = 'whatsapp_crm_dev1_store_v2';

const emptyDisconnectedAccount = {
    connected: false,
    status: 'disconnected',
    businessName: 'Not Connected',
    phone: '',
    verified: false,
    qualityRating: 'Unverified',
    messagingLimit: '250/day',
    channelType: 'WhatsApp Cloud API',
    lastSynced: 'Never',
};

const normalizeApiChannel = (ch) => {
    if (!ch) return emptyDisconnectedAccount;
    const isConnected = ch.status === 'CONNECTED' || ch.status === 'connected';
    const rawChannel = ch.channelType || ch.channel || 'WhatsApp';
    return {
        id: ch.id,
        customerId: ch.customerId,
        channel: rawChannel,
        connected: isConnected,
        status: isConnected ? 'connected' : 'disconnected',
        verified: isConnected,
        businessName: ch.businessName || 'WhatsApp Business Cloud',
        phone: ch.phoneOrUsername || '',
        wabaId: ch.wabaId || '',
        phoneNumberId: ch.phoneNumberId || '',
        qualityRating: ch.qualityRating || (isConnected ? 'High (Green)' : 'Unverified'),
        messagingLimit: ch.messagingLimit || '10K/day',
        channelType:
            rawChannel === 'Telegram'
                ? 'Telegram Bot API'
                : ch.onboardingMode === 'COEXISTENCE'
                ? 'WhatsApp Business App (Coexistence)'
                : 'WhatsApp Cloud API',
        onboardingMode: ch.onboardingMode || 'CLOUD_API',
        isOnBizApp: Boolean(ch.isOnBizApp),
        coexistenceStatus: ch.coexistenceStatus || null,
        contactsSyncStatus: ch.contactsSyncStatus || null,
        historySyncStatus: ch.historySyncStatus || null,
        lastSynced: ch.connectedAt ? new Date(ch.connectedAt).toLocaleString() : (ch.updatedAt ? new Date(ch.updatedAt).toLocaleString() : 'Just now'),
    };
};

const mergeWhatsAppChannels = (channelList, prevAccountsByCustomer, prevPrimaryAccount) => {
    const nextAccountsByCustomer = { ...prevAccountsByCustomer };
    const seenConnectedByCustomer = new Set();
    const seenAnyByCustomer = new Set();
    let primaryAccount = prevPrimaryAccount;
    let foundConnectedPrimary = false;

    channelList.forEach((ch) => {
        const rawChannel = ch.channelType || ch.channel || 'WhatsApp';
        if (rawChannel !== 'WhatsApp') return;

        const normalized = normalizeApiChannel(ch);
        if (ch.customerId) {
            if (!seenAnyByCustomer.has(ch.customerId) || (!seenConnectedByCustomer.has(ch.customerId) && normalized.connected)) {
                nextAccountsByCustomer[ch.customerId] = normalized;
                seenAnyByCustomer.add(ch.customerId);
            }
            if (normalized.connected) {
                seenConnectedByCustomer.add(ch.customerId);
            }
        }
        if (!foundConnectedPrimary || normalized.connected) {
            primaryAccount = normalized;
            if (normalized.connected) foundConnectedPrimary = true;
        }
    });

    return { nextAccountsByCustomer, primaryAccount };
};

const normalizeApiConversation = (conv) => ({
    id: conv.id,
    customerId: conv.customerId,
    assigned_to: conv.assignedTo || '',
    assignedUser: conv.assignedUser || null,
    lead_id: conv.leadId || conv.lead?.id || null,
    lead_name: conv.contactName || conv.lead?.name || conv.externalContactId || 'Unknown Contact',
    lead_phone: conv.externalContactId || conv.lead?.phone || '',
    unread_count: conv.unreadCount ?? 0,
    channel: conv.channel || 'WhatsApp',
    tag: Array.isArray(conv.tags) && conv.tags.length > 0 ? conv.tags[0] : (conv.lead?.stage || 'New Lead'),
    tags: Array.isArray(conv.tags) ? conv.tags : [],
    notes: '',
    optedOut: Boolean(conv.optedOut),
    aiPaused: Boolean(conv.aiPaused),
    lastInboundAt: conv.lastInboundAt || null,
    lastAgentReplyAt: conv.lastAgentReplyAt || null,
    last_message: conv.lastMessagePreview || '',
    last_message_time: conv.lastMessageAt || conv.updatedAt || conv.createdAt,
    last_message_status: conv.lastMessageStatus || null,
});

const normalizeApiMessage = (msg) => ({
    id: msg.id,
    conversation_id: msg.conversationId,
    sender_type: msg.senderType || 'Agent',
    origin: msg.origin || 'CRM_API',
    message: msg.body || '',
    messageType: msg.messageType || 'text',
    mediaUrl: msg.mediaUrl || null,
    mediaMimeType: msg.mediaMimeType || null,
    isInternalNote: Boolean(msg.isInternalNote),
    created_at: msg.providerTimestamp || msg.createdAt,
    status: msg.status || null,
    error_reason: msg.errorReason || null,
});

const buildInitialAccountsByCustomer = () => ({
    'cust-001': { ...initialWhatsAppAccount, customerId: 'cust-001', businessName: 'Apex Digital Official', phone: '+1 (555) 210-8840', connected: true, status: 'connected', qualityRating: 'High (Green)', messagingLimit: '100K/day' },
    'cust-002': { ...initialWhatsAppAccount, customerId: 'cust-002', businessName: 'NovaRetail Official Store', phone: '+44 20 7946 0921', connected: true, status: 'connected', qualityRating: 'High (Green)', messagingLimit: '50K/day' },
    'cust-003': { ...initialWhatsAppAccount, customerId: 'cust-003', businessName: 'Crescent Health Desk', phone: '+971 4 321 9900', connected: true, status: 'connected', qualityRating: 'High (Green)', messagingLimit: '100K/day' },
    'cust-004': { ...initialWhatsAppAccount, customerId: 'cust-004', businessName: 'Horizon Commerce Support', phone: '+91 22 4000 7788', connected: true, status: 'connected', qualityRating: 'Medium (Yellow)', messagingLimit: '10K/day' },
    'cust-007': { connected: false, status: 'disconnected', businessName: 'BlankCanvas Trial Co', phone: '', verified: false, qualityRating: 'Unverified', messagingLimit: '250/day', channelType: 'Not Connected', lastSynced: 'Never' },
});

// Helper to load persisted state from localStorage safely
const loadPersistedState = () => {
    if (isApiAuthEnabled()) {
        try {
            localStorage.removeItem(STORAGE_KEY);
        } catch {
            // ignore storage cleanup errors
        }
        return {
            account: emptyDisconnectedAccount,
            accountsByCustomer: {},
            conversations: [],
            messagesStore: {},
            selectedConvId: null,
        };
    }
    try {
        const item = localStorage.getItem(STORAGE_KEY);
        if (item) {
            const parsed = JSON.parse(item);
            return {
                account: parsed.account || initialWhatsAppAccount,
                accountsByCustomer: parsed.accountsByCustomer || buildInitialAccountsByCustomer(),
                conversations: parsed.conversations || initialWhatsAppConversations,
                messagesStore: parsed.messagesStore || initialWhatsAppMessages,
                selectedConvId: parsed.selectedConvId || initialWhatsAppConversations[0]?.id || null,
            };
        }
    } catch (err) {
        console.warn('[WhatsApp Store] Failed to load localStorage state:', err);
    }
    return {
        account: initialWhatsAppAccount,
        accountsByCustomer: buildInitialAccountsByCustomer(),
        conversations: initialWhatsAppConversations,
        messagesStore: initialWhatsAppMessages,
        selectedConvId: initialWhatsAppConversations[0]?.id || null,
    };
};

// Helper to save to localStorage
const persistState = (state) => {
    if (isApiAuthEnabled()) return;
    try {
        const payload = {
            account: state.account,
            accountsByCustomer: state.accountsByCustomer,
            conversations: state.conversations,
            messagesStore: state.messagesStore,
            selectedConvId: state.selectedConvId,
        };
        localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch (err) {
        console.warn('[WhatsApp Store] Failed to persist state:', err);
    }
};

const initialData = loadPersistedState();

const useWhatsAppStore = create((set, get) => ({
    account: initialData.account,
    accountsByCustomer: initialData.accountsByCustomer,
    telegramAccountsByCustomer: {},
    telegramSubscribersByCustomer: {},
    loadingTelegramSubscribers: false,
    telegramSubscribersError: null,
    conversations: initialData.conversations,
    messagesStore: initialData.messagesStore,
    selectedConvId: initialData.selectedConvId,
    searchTerm: '',
    filterTab: 'all', // 'all' | 'unread' | 'read'
    channelFilter: 'all', // 'all' | 'WhatsApp' | 'Telegram'
    categoryTab: 'All Contacts', // 'All Contacts' | 'Order Request' | 'Unreplied' | 'Tickets'
    isStatsOpen: false,
    isConnectModalOpen: false,
    isDisconnectModalOpen: false,
    mobileView: 'list', // 'list' | 'chat'
    loadingInbox: false,
    inboxError: null,

    fetchMessages: async (convId) => {
        if (!isApiAuthEnabled() || !convId) return [];
        const res = await apiRequest(`/conversations/${convId}/messages?limit=100`);
        const items = Array.isArray(res?.data) ? res.data.map(normalizeApiMessage) : [];
        set((state) => ({
            messagesStore: {
                ...state.messagesStore,
                [convId]: items,
            },
        }));
        return items;
    },

    fetchChannels: async (customerId = null) => {
        if (!isApiAuthEnabled()) return [];
        const query = customerId && customerId !== 'All' && customerId !== 'platform'
            ? `?customerId=${encodeURIComponent(customerId)}`
            : '';
        const res = await apiRequest(`/channels${query}`);
        const channelList = Array.isArray(res?.data) ? res.data : [];
        const { nextAccountsByCustomer, primaryAccount } = mergeWhatsAppChannels(
            channelList,
            get().accountsByCustomer,
            get().account
        );

        const nextTelegramByCustomer = { ...get().telegramAccountsByCustomer };
        channelList.forEach((ch) => {
            if ((ch.channelType || ch.channel) === 'Telegram' && ch.customerId) {
                const normalized = normalizeApiChannel(ch);
                if (!nextTelegramByCustomer[ch.customerId] || normalized.connected) {
                    nextTelegramByCustomer[ch.customerId] = normalized;
                }
            }
        });

        set({
            accountsByCustomer: nextAccountsByCustomer,
            account: primaryAccount,
            telegramAccountsByCustomer: nextTelegramByCustomer,
        });
        return channelList;
    },

    fetchInboxData: async (customerId = null) => {
        if (!isApiAuthEnabled()) return;
        set({ loadingInbox: true, inboxError: null });
        try {
            const query = customerId && customerId !== 'All' && customerId !== 'platform'
                ? `?limit=100&customerId=${encodeURIComponent(customerId)}`
                : '?limit=100';
            const convPromise = apiRequest(`/conversations${query}`);
            const channelQuery = customerId && customerId !== 'All' && customerId !== 'platform'
                ? `?customerId=${encodeURIComponent(customerId)}`
                : '';
            const channelsPromise = apiRequest(`/channels${channelQuery}`).catch(() => ({ data: [] }));
            const [convRes, chRes] = await Promise.all([convPromise, channelsPromise]);

            const nextConversations = Array.isArray(convRes?.data)
                ? convRes.data.map(normalizeApiConversation)
                : [];
            const channelList = Array.isArray(chRes?.data) ? chRes.data : [];
            const { nextAccountsByCustomer, primaryAccount } = mergeWhatsAppChannels(
                channelList,
                get().accountsByCustomer,
                get().account
            );

            const currentSelected = get().selectedConvId;
            const hasSelected = nextConversations.some((c) => c.id === currentSelected);
            const nextSelectedId = hasSelected ? currentSelected : (nextConversations[0]?.id || null);

            set({
                conversations: nextConversations,
                account: primaryAccount,
                accountsByCustomer: nextAccountsByCustomer,
                selectedConvId: nextSelectedId,
                loadingInbox: false,
                inboxError: null,
            });

            if (nextSelectedId) {
                await get().fetchMessages(nextSelectedId);
            }
        } catch (err) {
            set({ loadingInbox: false, inboxError: err.message || 'Failed to load inbox' });
        }
    },

    // Navigation & UI state
    setSelectedConvId: (id) => {
        const target = get().conversations.find((c) => c.id === id);
        set((state) => {
            const nextConversations = state.conversations.map((c) =>
                c.id === id ? { ...c, unread_count: 0 } : c
            );
            const nextState = {
                ...state,
                selectedConvId: id,
                conversations: nextConversations,
                mobileView: 'chat',
            };
            persistState(nextState);
            return nextState;
        });
        if (isApiAuthEnabled() && id) {
            get().fetchMessages(id).catch(() => {});
            if (target && (target.unread_count || 0) > 0) {
                apiRequest(`/conversations/${id}`, {
                    method: 'PATCH',
                    body: { unreadCount: 0 },
                }).catch(() => {});
            }
        }
    },

    setMobileView: (view) => set({ mobileView: view }),
    setSearchTerm: (term) => set({ searchTerm: term }),
    setFilterTab: (tab) => set({ filterTab: tab }),
    setChannelFilter: (channelFilter) => set({ channelFilter }),
    setCategoryTab: (tab) => set({ categoryTab: tab }),
    setIsStatsOpen: (open) => set({ isStatsOpen: open }),
    setIsConnectModalOpen: (open) => set({ isConnectModalOpen: open }),
    setIsDisconnectModalOpen: (open) => set({ isDisconnectModalOpen: open }),

    getAccountForCustomer: (customerId) => {
        const state = get();
        if (!customerId || customerId === 'platform' || customerId === 'All') {
            return state.account;
        }
        return state.accountsByCustomer?.[customerId] || {
            connected: false,
            status: 'disconnected',
            businessName: 'Not Connected',
            phone: '',
            verified: false,
            qualityRating: 'Unverified',
            messagingLimit: '250/day',
            channelType: 'WhatsApp Cloud API',
            lastSynced: 'Never',
        };
    },

    getTelegramAccountForCustomer: (customerId) => {
        const state = get();
        if (!customerId || customerId === 'All' || customerId === 'platform' || customerId === '__unassigned__') {
            return Object.values(state.telegramAccountsByCustomer || {})[0] || {
                ...emptyDisconnectedAccount,
                channel: 'Telegram',
                channelType: 'Telegram Bot API',
            };
        }
        return state.telegramAccountsByCustomer?.[customerId] || {
            ...emptyDisconnectedAccount,
            customerId,
            channel: 'Telegram',
            channelType: 'Telegram Bot API',
        };
    },

    connectTelegramBot: async (botToken, customerId = null) => {
        if (!isApiAuthEnabled()) {
            return null;
        }
        const query = customerId && customerId !== 'All' && customerId !== 'platform'
            ? `?customerId=${encodeURIComponent(customerId)}`
            : '';
        const res = await apiRequest(`/channels/telegram/connect${query}`, {
            method: 'POST',
            body: { botToken: String(botToken || '').trim() },
        });
        const normalized = normalizeApiChannel(res?.data);
        const targetCid = normalized.customerId || customerId;
        set((state) => ({
            telegramAccountsByCustomer: targetCid
                ? { ...state.telegramAccountsByCustomer, [targetCid]: normalized }
                : state.telegramAccountsByCustomer,
        }));
        return normalized;
    },

    disconnectTelegramBot: async (customerId = null) => {
        if (!isApiAuthEnabled()) {
            return null;
        }
        const existing = get().getTelegramAccountForCustomer(customerId);
        const query = customerId && customerId !== 'All' && customerId !== 'platform'
            ? `?customerId=${encodeURIComponent(customerId)}`
            : '';
        const res = await apiRequest(`/channels/telegram/disconnect${query}`, {
            method: 'POST',
            body: existing?.id ? { channelAccountId: existing.id } : {},
        });
        const normalized = normalizeApiChannel(res?.data);
        const targetCid = normalized.customerId || customerId;
        set((state) => ({
            telegramAccountsByCustomer: targetCid
                ? { ...state.telegramAccountsByCustomer, [targetCid]: normalized }
                : state.telegramAccountsByCustomer,
        }));
        return normalized;
    },

    fetchTelegramSubscribers: async (customerId = null) => {
        if (!isApiAuthEnabled()) {
            return [];
        }
        set({ loadingTelegramSubscribers: true, telegramSubscribersError: null });
        try {
            const query = customerId && customerId !== 'All' && customerId !== 'platform'
                ? `?customerId=${encodeURIComponent(customerId)}`
                : '';
            const res = await apiRequest(`/channels/telegram/subscribers${query}`);
            const list = Array.isArray(res?.data) ? res.data : [];
            const key = customerId && customerId !== 'All' && customerId !== 'platform' ? customerId : '__default__';
            set((state) => ({
                telegramSubscribersByCustomer: {
                    ...state.telegramSubscribersByCustomer,
                    [key]: list,
                },
                loadingTelegramSubscribers: false,
                telegramSubscribersError: null,
            }));
            return list;
        } catch (err) {
            set({
                loadingTelegramSubscribers: false,
                telegramSubscribersError: err?.message || 'Failed to load Telegram subscribers',
            });
            return [];
        }
    },

    // Account Actions (per-tenant aware)
    connectAccount: async (customData = {}, customerId = null) => {
        if (isApiAuthEnabled()) {
            const targetCid = customerId || customData.customerId;
            const query = targetCid && targetCid !== 'All' && targetCid !== 'platform'
                ? `?customerId=${encodeURIComponent(targetCid)}`
                : '';
            const payload = {
                businessName: customData.businessName || 'WhatsApp Business Cloud',
                phoneOrUsername: customData.phone || customData.phoneOrUsername || '',
                wabaId: customData.wabaId || '',
                phoneNumberId: customData.phoneNumberId || '',
                accessToken: customData.accessToken || '',
                ...(customData.qualityRating ? { qualityRating: customData.qualityRating } : {}),
                ...(customData.messagingLimit ? { messagingLimit: customData.messagingLimit } : {}),
            };
            const res = await apiRequest(`/channels/whatsapp/connect${query}`, {
                method: 'POST',
                body: payload,
            });
            const normalized = normalizeApiChannel(res?.data);
            set((state) => ({
                account: normalized,
                accountsByCustomer: normalized.customerId
                    ? { ...state.accountsByCustomer, [normalized.customerId]: normalized }
                    : state.accountsByCustomer,
                isConnectModalOpen: false,
            }));
            return normalized;
        }
        set((state) => {
            const targetCid = customerId || customData.customerId || 'cust-001';
            const prevAcc = state.accountsByCustomer?.[targetCid] || state.account;
            const nextAccount = {
                ...prevAcc,
                customerId: targetCid,
                connected: true,
                status: 'connected',
                verified: true,
                businessName: customData.businessName || prevAcc.businessName || 'WhatsApp Business Cloud',
                phone: customData.phone || prevAcc.phone || '+1 (555) 019-2834',
                wabaId: customData.wabaId || prevAcc.wabaId || `WABA-${targetCid.toUpperCase()}-901`,
                channelType: customData.channelType || 'WhatsApp Cloud API (Embedded Signup)',
                lastSynced: 'Just now',
                qualityRating: 'High (Green)',
                messagingLimit: customData.messagingLimit || '10K/day',
            };
            const nextMap = { ...state.accountsByCustomer, [targetCid]: nextAccount };
            const nextState = {
                ...state,
                account: targetCid === 'cust-001' ? nextAccount : state.account,
                accountsByCustomer: nextMap,
                isConnectModalOpen: false,
            };
            persistState(nextState);
            return nextState;
        });
    },

    fetchEmbeddedSignupSession: async (customerId = null) => {
        if (!isApiAuthEnabled()) return null;
        const query =
            customerId && customerId !== 'All' && customerId !== 'platform'
                ? `?customerId=${encodeURIComponent(customerId)}`
                : '';
        try {
            const res = await apiRequest(`/channels/whatsapp/embedded-signup/session${query}`);
            return res?.data || null;
        } catch {
            return null;
        }
    },

    connectWhatsAppEmbeddedSignup: async (payload, customerId = null) => {
        if (!isApiAuthEnabled()) {
            return get().connectAccount(payload, customerId);
        }
        const query = customerId && customerId !== 'All' && customerId !== 'platform'
            ? `?customerId=${encodeURIComponent(customerId)}`
            : '';
        const res = await apiRequest(`/channels/whatsapp/embedded-signup${query}`, {
            method: 'POST',
            body: payload,
        });
        const ch = res?.data;
        const resolvedCid = ch?.customerId || customerId || 'cust-001';
        set((state) => {
            const nextAccount = {
                id: ch?.id,
                connected: ch?.status === 'connected',
                status: ch?.status || 'connected',
                businessName: ch?.businessName || 'WhatsApp Business',
                phone: ch?.phoneOrUsername || '',
                channelType:
                    ch?.onboardingMode === 'COEXISTENCE'
                        ? 'WhatsApp Business App (Coexistence)'
                        : 'WhatsApp Cloud API (Embedded Signup)',
                onboardingMode: ch?.onboardingMode || 'CLOUD_API',
                isOnBizApp: Boolean(ch?.isOnBizApp),
                coexistenceStatus: ch?.coexistenceStatus || null,
                contactsSyncStatus: ch?.contactsSyncStatus || null,
                historySyncStatus: ch?.historySyncStatus || null,
                wabaId: ch?.wabaId || '',
                phoneNumberId: ch?.phoneNumberId || '',
                qualityRating: ch?.qualityRating || 'Green',
                messagingLimit: ch?.messagingLimit || '1K/day',
                webhookSubscribed: Boolean(ch?.webhookSubscribed),
                connectedAt: ch?.lastSyncedAt || new Date().toISOString(),
            };
            const nextMap = { ...state.accountsByCustomer, [resolvedCid]: nextAccount };
            const nextState = {
                ...state,
                account: resolvedCid === state.activeCustomerId ? nextAccount : state.account,
                accountsByCustomer: nextMap,
                isConnectModalOpen: false,
            };
            persistState(nextState);
            return nextState;
        });
        return ch;
    },

    setAccountStatus: (status, customerId = 'cust-001') => {
        set((state) => {
            const prevAcc = state.accountsByCustomer?.[customerId] || state.account;
            const nextAccount = { ...prevAcc, status };
            const nextMap = { ...state.accountsByCustomer, [customerId]: nextAccount };
            const nextState = { ...state, account: customerId === 'cust-001' ? nextAccount : state.account, accountsByCustomer: nextMap };
            persistState(nextState);
            return nextState;
        });
    },

    disconnectAccount: async (customerId = 'cust-001') => {
        if (isApiAuthEnabled()) {
            const existing = get().accountsByCustomer?.[customerId] || get().account;
            const query = customerId && customerId !== 'All' && customerId !== 'platform' && customerId !== 'cust-001'
                ? `?customerId=${encodeURIComponent(customerId)}`
                : '';
            const res = await apiRequest(`/channels/whatsapp/disconnect${query}`, {
                method: 'POST',
                body: existing?.id ? { channelAccountId: existing.id } : {},
            });
            const normalized = normalizeApiChannel(res?.data);
            set((state) => ({
                account: normalized,
                accountsByCustomer: normalized.customerId
                    ? { ...state.accountsByCustomer, [normalized.customerId]: normalized }
                    : state.accountsByCustomer,
                isDisconnectModalOpen: false,
            }));
            return normalized;
        }
        set((state) => {
            const prevAcc = state.accountsByCustomer?.[customerId] || state.account;
            const nextAccount = {
                ...prevAcc,
                connected: false,
                status: 'disconnected',
                lastSynced: 'Disconnected',
            };
            const nextMap = { ...state.accountsByCustomer, [customerId]: nextAccount };
            const nextState = {
                ...state,
                account: customerId === 'cust-001' ? nextAccount : state.account,
                accountsByCustomer: nextMap,
                isDisconnectModalOpen: false,
            };
            persistState(nextState);
            return nextState;
        });
    },

    reconnectAccount: (customerId = 'cust-001') => {
        if (isApiAuthEnabled()) {
            set({ isConnectModalOpen: true });
            return;
        }
        set((state) => {
            const prevAcc = state.accountsByCustomer?.[customerId] || state.account;
            const nextAccount = {
                ...prevAcc,
                connected: true,
                status: 'connected',
                lastSynced: 'Just now',
            };
            const nextMap = { ...state.accountsByCustomer, [customerId]: nextAccount };
            const nextState = { ...state, account: customerId === 'cust-001' ? nextAccount : state.account, accountsByCustomer: nextMap };
            persistState(nextState);
            return nextState;
        });
    },

    assignConversation: async (convId, assigneeId) => {
        if (isApiAuthEnabled()) {
            const res = await apiRequest(`/conversations/${convId}`, {
                method: 'PATCH',
                body: { assignedTo: assigneeId || null },
            });
            const updated = res?.data;
            set((state) => ({
                conversations: state.conversations.map((c) =>
                    c.id === convId
                        ? { ...c, assigned_to: updated?.assignedTo ?? (assigneeId || '') }
                        : c
                ),
            }));
            return;
        }
        set((state) => {
            const nextConversations = state.conversations.map((c) =>
                c.id === convId ? { ...c, assigned_to: assigneeId || '' } : c
            );
            const nextState = { ...state, conversations: nextConversations };
            persistState(nextState);
            return nextState;
        });
    },

    updateConversationTags: async (convId, tags = []) => {
        if (isApiAuthEnabled()) {
            const res = await apiRequest(`/conversations/${convId}`, {
                method: 'PATCH',
                body: { tags },
            });
            const nextTags = Array.isArray(res?.data?.tags) ? res.data.tags : tags;
            set((state) => ({
                conversations: state.conversations.map((c) =>
                    c.id === convId ? { ...c, tags: nextTags, tag: nextTags[0] || c.tag } : c
                ),
            }));
            return;
        }
        set((state) => {
            const nextConversations = state.conversations.map((c) =>
                c.id === convId ? { ...c, tags, tag: tags[0] || c.tag } : c
            );
            const nextState = { ...state, conversations: nextConversations };
            persistState(nextState);
            return nextState;
        });
    },

    updateConversationNotes: async (convId, notes = '') => {
        if (isApiAuthEnabled()) {
            await apiRequest(`/conversations/${convId}`, {
                method: 'PATCH',
                body: { notes },
            });
            set((state) => ({
                conversations: state.conversations.map((c) =>
                    c.id === convId ? { ...c, notes } : c
                ),
            }));
            return;
        }
        set((state) => {
            const nextConversations = state.conversations.map((c) =>
                c.id === convId ? { ...c, notes } : c
            );
            const nextState = { ...state, conversations: nextConversations };
            persistState(nextState);
            return nextState;
        });
    },

    toggleConversationOptOut: async (convId, optedOut) => {
        if (isApiAuthEnabled()) {
            const res = await apiRequest(`/conversations/${convId}`, {
                method: 'PATCH',
                body: { optedOut: Boolean(optedOut) },
            });
            const nextOptOut = res?.data?.optedOut ?? Boolean(optedOut);
            set((state) => ({
                conversations: state.conversations.map((c) =>
                    c.id === convId ? { ...c, optedOut: nextOptOut } : c
                ),
            }));
            return;
        }
        set((state) => {
            const nextConversations = state.conversations.map((c) =>
                c.id === convId ? { ...c, optedOut: Boolean(optedOut) } : c
            );
            const nextState = { ...state, conversations: nextConversations };
            persistState(nextState);
            return nextState;
        });
    },

    toggleAiHandover: async (convId, aiPaused) => {
        if (isApiAuthEnabled()) {
            const res = await apiRequest(`/conversations/${convId}`, {
                method: 'PATCH',
                body: { aiPaused: Boolean(aiPaused) },
            });
            const nextAiPaused = res?.data?.aiPaused ?? Boolean(aiPaused);
            set((state) => ({
                conversations: state.conversations.map((c) =>
                    c.id === convId ? { ...c, aiPaused: nextAiPaused } : c
                ),
            }));
            return;
        }
        set((state) => {
            const nextConversations = state.conversations.map((c) =>
                c.id === convId ? { ...c, aiPaused: Boolean(aiPaused) } : c
            );
            const nextState = { ...state, conversations: nextConversations };
            persistState(nextState);
            return nextState;
        });
    },

    openOrCreateConversationForLead: async (lead, targetCustomerId = null) => {
        if (!lead) return null;
        const resolvedCustomerId =
            targetCustomerId && targetCustomerId !== 'All' && targetCustomerId !== 'platform'
                ? targetCustomerId
                : null;
        if (isApiAuthEnabled() && !resolvedCustomerId) {
            throw new Error('Please select a Customer Workspace before opening a conversation.');
        }

        const state = get();
        const leadPhoneTail = String(lead.phone || '').replace(/\D/g, '').slice(-9);
        const existing = state.conversations.find((c) => {
            if (resolvedCustomerId && c.customerId !== resolvedCustomerId) return false;
            if (lead.id && String(c.lead_id) === String(lead.id)) return true;
            const cTail = String(c.lead_phone || '').replace(/\D/g, '').slice(-9);
            return leadPhoneTail.length >= 7 && cTail === leadPhoneTail;
        });
        if (existing) {
            get().setSelectedConvId(existing.id);
            return existing.id;
        }
        if (isApiAuthEnabled()) {
            // Never pass cross-tenant assignedTo; only forward if lead belongs to the same workspace.
            const sameTenantAssignee =
                lead.assigned_to && lead.customerId && lead.customerId === resolvedCustomerId
                    ? lead.assigned_to
                    : undefined;
            const res = await apiRequest('/conversations', {
                method: 'POST',
                body: {
                    customerId: resolvedCustomerId,
                    ...(lead.id ? { leadId: lead.id } : {}),
                    channel: lead.source === 'Telegram' ? 'Telegram' : 'WhatsApp',
                    externalContactId: lead.phone || lead.email || lead.name || 'unknown',
                    ...(sameTenantAssignee ? { assignedTo: sameTenantAssignee } : {}),
                    tags: lead.stage ? [lead.stage] : [],
                },
            });
            const created = normalizeApiConversation(res?.data?.conversation || res?.data);
            set((prev) => ({
                conversations: prev.conversations.some((c) => c.id === created.id)
                    ? prev.conversations
                    : [created, ...prev.conversations],
                selectedConvId: created.id,
                mobileView: 'chat',
            }));
            await get().fetchMessages(created.id).catch(() => {});
            return created.id;
        }
        const newConvId = `conv-${Date.now()}`;
        const newConv = {
            id: newConvId,
            customerId: lead.customerId || 'cust-001',
            assigned_to: lead.assigned_to || '',
            lead_id: lead.id || null,
            lead_name: lead.name || 'New Contact',
            lead_phone: lead.phone || '',
            unread_count: 0,
            channel: lead.source === 'Telegram' ? 'Telegram' : 'WhatsApp',
            tag: lead.stage || 'New Lead',
            tags: [lead.stage || 'New Lead'],
            notes: '',
            optedOut: lead.consentStatus === 'Opted Out',
            aiPaused: false,
            lastInboundAt: new Date().toISOString(),
            last_message: 'Started direct CRM conversation thread',
            last_message_time: new Date().toISOString(),
            last_message_status: 'sent',
        };
        const nextConversations = [newConv, ...state.conversations];
        const nextMessagesStore = { ...state.messagesStore, [newConvId]: [] };
        const nextState = {
            ...state,
            conversations: nextConversations,
            messagesStore: nextMessagesStore,
            selectedConvId: newConvId,
            mobileView: 'chat',
        };
        persistState(nextState);
        set(nextState);
        return newConvId;
    },

    // Send Outgoing Message with Predictable Status Progression
    sendMessage: async (convId, text, forceStatus = null, options = {}) => {
        if (!text || !text.trim() || !convId) return;

        if (isApiAuthEnabled()) {
            const res = await apiRequest(`/conversations/${convId}/messages`, {
                method: 'POST',
                body: {
                    messageType: options.messageType || 'text',
                    body: text.trim(),
                    isInternalNote: Boolean(options.isInternalNote),
                },
            });
            const created = normalizeApiMessage(res?.data);
            set((state) => {
                const convMessages = state.messagesStore[convId] || [];
                const alreadyExists = convMessages.some((m) => m.id === created.id);
                return {
                    messagesStore: {
                        ...state.messagesStore,
                        [convId]: alreadyExists ? convMessages : [...convMessages, created],
                    },
                    conversations: state.conversations.map((c) =>
                        c.id === convId
                            ? {
                                  ...c,
                                  last_message: created.message,
                                  last_message_time: created.created_at,
                                  last_message_status: created.status,
                                  ...(!options.isInternalNote
                                      ? {
                                            aiPaused: true,
                                            lastAgentReplyAt: created.created_at || new Date().toISOString(),
                                        }
                                      : {}),
                              }
                            : c
                    ),
                };
            });
            return created.id;
        }

        const messageId = 'msg-' + Date.now() + '-' + Math.floor(Math.random() * 1000);
        const timestamp = new Date().toISOString();
        const initialStatus = forceStatus || 'sent';

        const newMsg = {
            id: messageId,
            conversation_id: convId,
            sender_type: 'Agent',
            message: text.trim(),
            created_at: timestamp,
            status: initialStatus,
            error_reason: initialStatus === 'failed' ? 'Simulated delivery failure' : null,
        };

        set((state) => {
            const convMessages = state.messagesStore[convId] || [];
            const nextMessagesStore = {
                ...state.messagesStore,
                [convId]: [...convMessages, newMsg],
            };

            const nextConversations = state.conversations.map((c) =>
                c.id === convId
                    ? {
                          ...c,
                          last_message: text.trim(),
                          last_message_time: timestamp,
                          last_message_status: initialStatus,
                          ...(!options.isInternalNote
                              ? { aiPaused: true, lastAgentReplyAt: timestamp }
                              : {}),
                      }
                    : c
            );

            const nextState = {
                ...state,
                messagesStore: nextMessagesStore,
                conversations: nextConversations,
            };
            persistState(nextState);
            return nextState;
        });

        // Predictable status transitions: sent -> delivered -> read (unless forced failed/sent)
        if (!forceStatus) {
            // Stage 1: Transition to 'delivered' after 1.4s
            setTimeout(() => {
                const currentStatus = get().messagesStore[convId]?.find((m) => m.id === messageId)?.status;
                if (currentStatus === 'sent') {
                    get().updateMessageStatus(convId, messageId, 'delivered');
                }
            }, 1400);

            // Stage 2: Transition to 'read' after 2.8s
            setTimeout(() => {
                const currentStatus = get().messagesStore[convId]?.find((m) => m.id === messageId)?.status;
                if (currentStatus === 'delivered') {
                    get().updateMessageStatus(convId, messageId, 'read');
                }
            }, 2800);
        }

        return messageId;
    },

    // Update Message Status (e.g. from sent -> delivered -> read)
    updateMessageStatus: (convId, messageId, newStatus) => {
        set((state) => {
            const convMessages = state.messagesStore[convId] || [];
            let hasUpdated = false;

            const nextConvMessages = convMessages.map((msg) => {
                if (msg.id === messageId) {
                    hasUpdated = true;
                    return {
                        ...msg,
                        status: newStatus,
                        error_reason: newStatus === 'failed' ? (msg.error_reason || 'Simulated delivery failure') : null,
                    };
                }
                return msg;
            });

            if (!hasUpdated) return state;

            const nextMessagesStore = {
                ...state.messagesStore,
                [convId]: nextConvMessages,
            };

            // Update conversation last_message_status if this was the last message
            const lastMsg = nextConvMessages[nextConvMessages.length - 1];
            const nextConversations = state.conversations.map((c) =>
                c.id === convId && lastMsg?.id === messageId
                    ? { ...c, last_message_status: newStatus }
                    : c
            );

            const nextState = {
                ...state,
                messagesStore: nextMessagesStore,
                conversations: nextConversations,
            };
            persistState(nextState);
            return nextState;
        });
    },

    // Retry a Failed Message (Updates existing message in place without creating a duplicate!)
    retryMessage: async (convId, messageId) => {
        if (isApiAuthEnabled()) {
            const res = await apiRequest(`/messages/${messageId}/retry`, {
                method: 'POST',
            });
            const retried = normalizeApiMessage(res?.data);
            set((state) => {
                const convMessages = state.messagesStore[convId] || [];
                const nextConvMessages = convMessages.map((m) => (m.id === messageId ? retried : m));
                const lastMsg = nextConvMessages[nextConvMessages.length - 1];
                return {
                    messagesStore: {
                        ...state.messagesStore,
                        [convId]: nextConvMessages,
                    },
                    conversations: state.conversations.map((c) =>
                        c.id === convId && lastMsg?.id === messageId
                            ? { ...c, last_message_status: retried.status }
                            : c
                    ),
                };
            });
            return retried;
        }
        const state = get();
        const convMessages = state.messagesStore[convId] || [];
        const targetMsg = convMessages.find((m) => m.id === messageId);
        if (!targetMsg || targetMsg.status !== 'failed') return;

        // Transition from 'failed' to 'sent'
        get().updateMessageStatus(convId, messageId, 'sent');

        // Predictable follow-through: sent -> delivered -> read
        setTimeout(() => {
            get().updateMessageStatus(convId, messageId, 'delivered');
        }, 1200);

        setTimeout(() => {
            get().updateMessageStatus(convId, messageId, 'read');
        }, 2400);
    },

    // Simulate Customer Incoming Reply
    simulateCustomerReply: (convId, customText = null) => {
        const targetConvId = convId || get().selectedConvId;
        if (!targetConvId) return;

        const repliesPool = [
            'Thank you for confirming! I will check and get back to you shortly.',
            'Could you please share more information regarding the enterprise plan tiers?',
            'Sounds great. I am ready to schedule the consultation call.',
            'Yes, that works perfectly for my schedule. Thanks for the quick update!',
            'Got it! What are the primary steps needed for onboarding?'
        ];

        const text = customText || repliesPool[Math.floor(Math.random() * repliesPool.length)];
        const messageId = 'msg-reply-' + Date.now();
        const timestamp = new Date().toISOString();

        const incomingMsg = {
            id: messageId,
            conversation_id: targetConvId,
            sender_type: 'Customer',
            message: text,
            created_at: timestamp,
            status: null, // Incoming messages do not have outgoing delivery ticks
        };

        set((state) => {
            const isCurrentlySelected = state.selectedConvId === targetConvId;
            const convMessages = state.messagesStore[targetConvId] || [];
            const isStopKeyword = /^\s*(stop|unsubscribe|optout|opt-out)\s*$/i.test(text);

            const nextMessagesStore = {
                ...state.messagesStore,
                [targetConvId]: [...convMessages, incomingMsg],
            };

            const nextConversations = state.conversations.map((c) =>
                c.id === targetConvId
                    ? {
                          ...c,
                          optedOut: isStopKeyword ? true : c.optedOut,
                          lastInboundAt: timestamp,
                          last_message: text,
                          last_message_time: timestamp,
                          last_message_status: null,
                          unread_count: isCurrentlySelected ? 0 : (c.unread_count || 0) + 1,
                      }
                    : c
            );

            const nextState = {
                ...state,
                messagesStore: nextMessagesStore,
                conversations: nextConversations,
            };
            persistState(nextState);
            return nextState;
        });
    },

    // Demo Helper: Cycle Status on Message Click (disabled in live API mode)
    cycleMessageStatus: (convId, messageId) => {
        if (isApiAuthEnabled()) return;
        const msg = get().messagesStore[convId]?.find((m) => m.id === messageId);
        if (!msg || msg.sender_type !== 'Agent') return;

        const order = ['sent', 'delivered', 'read', 'failed'];
        const currentIndex = order.indexOf(msg.status || 'sent');
        const nextStatus = order[(currentIndex + 1) % order.length];

        get().updateMessageStatus(convId, messageId, nextStatus);
    },

    // Reset Store to initial mock dataset
    resetToDefaultData: () => {
        localStorage.removeItem(STORAGE_KEY);
        set({
            account: initialWhatsAppAccount,
            conversations: initialWhatsAppConversations,
            messagesStore: initialWhatsAppMessages,
            selectedConvId: initialWhatsAppConversations[0]?.id || null,
            searchTerm: '',
            filterTab: 'all',
            mobileView: 'list',
        });
    },

    // Dynamic Statistics Calculation
    getStats: (forSelectedConvOnly = false) => {
        const state = get();
        let targetMessages = [];

        if (forSelectedConvOnly && state.selectedConvId) {
            targetMessages = state.messagesStore[state.selectedConvId] || [];
        } else {
            Object.values(state.messagesStore).forEach((list) => {
                if (Array.isArray(list)) {
                    targetMessages.push(...list);
                }
            });
        }

        const total = targetMessages.length;
        const incoming = targetMessages.filter((m) => m.sender_type === 'Customer').length;
        const outgoing = targetMessages.filter((m) => m.sender_type === 'Agent');
        const outgoingCount = outgoing.length;

        const sent = outgoing.filter((m) => m.status === 'sent').length;
        const delivered = outgoing.filter((m) => m.status === 'delivered').length;
        const read = outgoing.filter((m) => m.status === 'read').length;
        const failed = outgoing.filter((m) => m.status === 'failed').length;

        return {
            total,
            incoming,
            outgoing: outgoingCount,
            sent,
            delivered,
            read,
            failed,
        };
    },
}));

export default useWhatsAppStore;
