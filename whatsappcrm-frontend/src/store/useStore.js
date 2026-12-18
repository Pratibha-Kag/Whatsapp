import { create } from 'zustand'
import {
    buildDefaultIntegrationsForCustomer,
    mockContacts,
    mockCustomerAccounts,
    mockExternalIntegrationsByCustomer,
    mockExternalSyncLogs,
    mockExternalSyncPreview,
    mockGoogleBusinessProfiles,
    mockScraperCategories,
    mockExtractedBusinessesByCustomer,
    mockScraperExecutionHistoryByCustomer,
    mockMetaTechPartnerInitialData,
    mockLegalCompanyInfo,
    mockLeadAutomationConfig,
    mockLeads,
    mockLeadSources,
    mockMessagePricing,
    mockUsers,
    mockWalletTransactions,
    mockNotifications,
    mockMetaAdsByCustomer,
} from '../mock/mockData'
import { DEFAULT_BRANDING, applyBrandingCssVars } from '../lib/brandingUtils'
import { normalizeLeadSourcesAndHandoff } from '../lib/leadSourceUtils'
import { normalizePhoneToE164, detectDuplicateLead } from '../lib/crmUtils'
import api, { apiDownloadText, apiRequest, clearAccessToken, isApiAuthEnabled } from '../services/api'
import { disconnectSocketClient } from '../services/socket'

// Maps backend/mock role enum -> frontend display role string (strict 3 active roles)
export const ROLE_MAP = {
    'SUPER_ADMIN': 'Super Admin',
    'ADMIN': 'Customer Admin',
    'CUSTOMER_ADMIN': 'Customer Admin',
    'AGENT': 'Agent',
    'CUSTOMER_SUPPORT': 'Agent',
    'SUPPORT': 'Agent',
    /* Legacy retired roles consolidated into Customer Admin / Agent:
    'MANAGER': 'Customer Admin',
    'TEAM_LEADER': 'Customer Admin',
    'COUNSELOR': 'Agent',
    */
}

export const ROLE_PATH_MAP = {
    'SUPER_ADMIN': 'super-admin',
    'ADMIN': 'admin',
    'CUSTOMER_ADMIN': 'admin',
    'AGENT': 'agent',
    'CUSTOMER_SUPPORT': 'agent',
    'SUPPORT': 'agent',
    /* Legacy retired role paths blocked in route guard:
    'MANAGER': 'admin',
    'TEAM_LEADER': 'admin',
    'COUNSELOR': 'agent',
    */
}

export const normalizeRoleKey = (roleValue) => {
    if (!roleValue) return '';
    return String(roleValue).trim().toUpperCase().replace(/\s+/g, '_');
}

export const getRolePath = (roleValue) => {
    const key = normalizeRoleKey(roleValue);
    return ROLE_PATH_MAP[key] || 'user';
}

export const PLATFORM_ACCOUNT = {
    id: 'platform',
    companyName: 'WhatsApp CRM Platform',
    workspaceCode: 'SUPER-GLOBAL',
    planTier: 'Platform Owner',
    status: 'Active',
    industry: 'Multi-Tenant Control',
    country: 'Global',
};

const safeParseJson = (raw) => {
    if (!raw) return null;
    try {
        return JSON.parse(raw);
    } catch {
        return null;
    }
};

const normalizeApiCustomer = (c) => {
    if (!c) return c;
    const quotaNum = Number(c.monthlyQuotaCount ?? c.monthlyQuota ?? 1000);
    return {
        ...c,
        // Customer API includes relation counts for live dashboard KPIs.
        // Preserve explicit customer-level counts if supplied, otherwise use
        // the filtered Prisma relation counts (excluding soft-deleted records).
        contactsCount: Number(c.contactsCount ?? c._count?.contacts ?? 0),
        leadsCount: Number(c.leadsCount ?? c._count?.leads ?? 0),
        monthlyQuotaCount: Number.isFinite(quotaNum) ? quotaNum : 1000,
        monthlyQuota: `${(Number.isFinite(quotaNum) ? quotaNum : 1000).toLocaleString()} msgs`,
        walletBalance: Number(c.walletBalance ?? 0),
        reservedBalance: Number(c.reservedBalance ?? 0),
        monthlySpend: Number(c.monthlySpend ?? 0),
        reselling: c.reselling || c.resellingConfig || {
            product: c.assignedSoftware || 'WhatsApp CRM',
            plan: c.planTier || 'Starter',
            monthlyPrice: 199,
            activationDate: c.createdAt ? String(c.createdAt).split('T')[0] : '',
            billingCycle: 'Monthly',
            status: c.status || 'Active',
        },
    };
};

const normalizeApiUser = (u) => {
    if (!u) return u;
    return {
        ...u,
        role: typeof u.role === 'object' && u.role !== null ? u.role.code : u.role,
    };
};

const normalizeApiTransaction = (tx) => {
    if (!tx) return tx;
    const created = tx.createdAt ? new Date(tx.createdAt) : new Date();
    const dateStr = created.toISOString().split('T')[0];
    return {
        ...tx,
        customerName: tx.customer?.companyName || tx.customerName || 'Workspace',
        date: tx.date || dateStr,
        timestamp: tx.timestamp || `${dateStr} ${created.toTimeString().slice(0, 5)}`,
        amount: Number(tx.amount ?? 0),
        balanceAfter: Number(tx.balanceAfter ?? 0),
        unitPrice: tx.unitPrice !== null && tx.unitPrice !== undefined ? Number(tx.unitPrice) : null,
    };
};

const mergePricingFromApi = (apiPricingList, currentPricing) => {
    if (!Array.isArray(apiPricingList)) return currentPricing;
    const next = { ...(currentPricing || mockMessagePricing) };
    apiPricingList.forEach((item) => {
        const cat = item.category;
        next[cat] = {
            ...(mockMessagePricing[cat] || { label: cat, color: 'blue' }),
            ...(next[cat] || {}),
            unitPrice: Number(item.unitPrice ?? 0),
            description: item.description || next[cat]?.description || '',
        };
    });
    return next;
};

const fromApiStage = (s) => (s === 'Follow_up' ? 'Follow-up' : s || 'New');
const toApiStage = (s) => (s === 'Follow-up' ? 'Follow_up' : s);
const fromApiConsent = (c) =>
    c === 'Opted_In' ? 'Opted In' : c === 'Opted_Out' ? 'Opted Out' : 'Consent Pending';
const toApiConsent = (c) =>
    c === 'Opted In' ? 'Opted_In' : c === 'Opted Out' ? 'Opted_Out' : 'Consent_Pending';

const normalizeApiLead = (l) => {
    if (!l) return l;
    return {
        ...l,
        stage: fromApiStage(l.stage),
        consentStatus: fromApiConsent(l.consentStatus),
        interested_country: l.interestedCountry || l.country || 'Global',
        assigned_to: l.assignedTo || l.assignedUser?.id || null,
        assigned_name: l.assignedUser?.name || l.assigned_name || null,
        createdByUserId: l.createdByUserId || l.createdByUser?.id || null,
        createdByName: l.createdByUser?.name || l.createdByName || null,
        createdByEmail: l.createdByUser?.email || null,
        originCustomerName: l.customer?.companyName || l.companyName || null,
        last_conversation_date: l.lastConversationAt || l.updatedAt || l.createdAt,
        next_followup_date: l.nextFollowupAt ? String(l.nextFollowupAt).split('T')[0] : null,
        created_at: l.createdAt,
    };
};

const normalizeApiContact = (c) => {
    if (!c) return c;
    return {
        ...c,
        assigned_to: c.assignedTo || null,
        consentStatus: fromApiConsent(c.consentStatus),
        lastContacted: c.lastContactedAt ? new Date(c.lastContactedAt).toLocaleDateString() : 'Never',
        customerSince: c.customerSince
            ? new Date(c.customerSince).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })
            : '',
        orders: Array.isArray(c.orders) ? c.orders : [],
        activities: Array.isArray(c.activities) ? c.activities : [],
    };
};

const useAppStore = create((set, get) => {
    // Attempt to recover demo session from localStorage
    const apiEnabled = isApiAuthEnabled();
    if (apiEnabled) {
        localStorage.removeItem('demo_customers');
        localStorage.removeItem('demo_users');
        localStorage.removeItem('demo_wallet_transactions');
        localStorage.removeItem('demo_message_pricing');
        localStorage.removeItem('demo_notifications');
        localStorage.removeItem('demo_branding');
        localStorage.removeItem('demo_leads');
        localStorage.removeItem('demo_contacts');
    }

    const parsedUser = safeParseJson(localStorage.getItem('user'));
    const parsedAccount = safeParseJson(localStorage.getItem('demo_customer_account'));
    const parsedBranding = apiEnabled ? null : safeParseJson(localStorage.getItem('demo_branding'));
    const parsedCustomers = apiEnabled ? null : safeParseJson(localStorage.getItem('demo_customers'));
    const parsedTransactions = apiEnabled ? null : safeParseJson(localStorage.getItem('demo_wallet_transactions'));
    const parsedPricing = apiEnabled ? null : safeParseJson(localStorage.getItem('demo_message_pricing'));
    const parsedLeads = apiEnabled ? null : safeParseJson(localStorage.getItem('demo_leads'));
    const parsedContacts = apiEnabled ? null : safeParseJson(localStorage.getItem('demo_contacts'));
    const parsedLeadSources = apiEnabled ? null : safeParseJson(localStorage.getItem('demo_lead_sources'));
    const parsedAutomation = apiEnabled ? null : safeParseJson(localStorage.getItem('demo_lead_automation'));
    const parsedExtIntegrations = apiEnabled ? null : safeParseJson(localStorage.getItem('demo_external_integrations'));
    const parsedExtLogs = apiEnabled ? null : safeParseJson(localStorage.getItem('demo_external_sync_logs'));
    const parsedExtPreview = apiEnabled ? null : safeParseJson(localStorage.getItem('demo_external_sync_preview'));
    const parsedGoogleProfiles = apiEnabled ? null : safeParseJson(localStorage.getItem('demo_google_business_profiles'));
    const parsedExtractedBusinesses = apiEnabled ? null : safeParseJson(localStorage.getItem('demo_extracted_businesses'));
    const parsedScraperExecutions = apiEnabled ? null : safeParseJson(localStorage.getItem('demo_scraper_executions'));
    const parsedMetaOnboarding = apiEnabled ? null : safeParseJson(localStorage.getItem('demo_meta_tech_partner'));
    const parsedUsers = apiEnabled ? null : safeParseJson(localStorage.getItem('demo_users'));
    const parsedNotifications = apiEnabled ? null : safeParseJson(localStorage.getItem('demo_notifications'));
    const parsedLeadSourcesByCustomer = apiEnabled ? null : safeParseJson(localStorage.getItem('demo_lead_sources_by_customer'));
    const parsedMetaAdsByCustomer = apiEnabled ? null : safeParseJson(localStorage.getItem('demo_meta_ads_by_customer'));

    if (apiEnabled) {
        [
            'demo_lead_sources',
            'demo_lead_sources_by_customer',
            'demo_meta_ads_by_customer',
            'demo_external_integrations',
            'demo_external_sync_logs',
            'demo_external_sync_preview',
            'demo_google_business_profiles',
            'demo_extracted_businesses',
            'demo_scraper_executions',
            'demo_lead_automation',
            'demo_meta_tech_partner',
        ].forEach((k) => localStorage.removeItem(k));
    }

    const buildDefaultSourcesForTenant = (custId) =>
        mockLeadSources.map((src) =>
            custId === 'cust-001'
                ? { ...src, config: { ...src.config }, fieldMapping: { ...src.fieldMapping } }
                : {
                      ...src,
                      connected: false,
                      enabled: false,
                      receivedCount: 0,
                      lastSync: 'Never',
                      lastTestStatus: 'Not connected',
                      config: { ...src.config },
                      fieldMapping: { ...src.fieldMapping },
                  }
        );

    const initialCustomers = apiEnabled
        ? []
        : (Array.isArray(parsedCustomers) && parsedCustomers.length > 0
            ? parsedCustomers
            : mockCustomerAccounts).map((c) => ({
                reservedBalance: 0,
                autoRechargeEnabled: c.id === 'cust-001',
                autoRechargeThreshold: 100,
                autoRechargeAmount: 250,
                monthlySpendCap: c.planTier === 'Enterprise' ? 2000 : 1000,
                autoPauseOnZeroBalance: true,
                ...c,
            }));
    const initialTransactions = apiEnabled
        ? []
        : (Array.isArray(parsedTransactions) && parsedTransactions.length > 0
            ? parsedTransactions
            : mockWalletTransactions);
    const initialPricing = apiEnabled
        ? {}
        : (!apiEnabled && parsedPricing && typeof parsedPricing === 'object'
            ? { ...mockMessagePricing, ...parsedPricing }
            : mockMessagePricing);
    const initialLeads = apiEnabled
        ? []
        : (Array.isArray(parsedLeads) && parsedLeads.length > 0
            ? parsedLeads
            : mockLeads);
    const initialContacts = apiEnabled
        ? []
        : (Array.isArray(parsedContacts) && parsedContacts.length > 0
            ? parsedContacts
            : mockContacts);
    const initialLeadSources = apiEnabled
        ? []
        : (Array.isArray(parsedLeadSources) && parsedLeadSources.length > 0
            ? parsedLeadSources
            : mockLeadSources);
    const initialLeadSourcesByCustomer = apiEnabled
        ? {}
        : (parsedLeadSourcesByCustomer && typeof parsedLeadSourcesByCustomer === 'object'
            ? parsedLeadSourcesByCustomer
            : initialCustomers.reduce((acc, c) => {
                  acc[c.id] = c.id === 'cust-001' ? initialLeadSources : buildDefaultSourcesForTenant(c.id);
                  return acc;
              }, {}));
    const initialUsers = apiEnabled
        ? []
        : (Array.isArray(parsedUsers) && parsedUsers.length > 0
            ? parsedUsers
            : mockUsers);
    const initialNotifications = apiEnabled
        ? []
        : (Array.isArray(parsedNotifications) && parsedNotifications.length > 0
            ? parsedNotifications
            : mockNotifications);
    const initialMetaAds = apiEnabled
        ? {}
        : (parsedMetaAdsByCustomer && typeof parsedMetaAdsByCustomer === 'object'
            ? parsedMetaAdsByCustomer
            : mockMetaAdsByCustomer);
    const initialAutomation = apiEnabled
        ? { autoReplyEnabled: false, triggerKeywords: [], defaultTemplate: '', delaySeconds: 0 }
        : (parsedAutomation && typeof parsedAutomation === 'object'
            ? { ...mockLeadAutomationConfig, ...parsedAutomation }
            : mockLeadAutomationConfig);
    const initialExtIntegrations = apiEnabled
        ? {}
        : (parsedExtIntegrations && typeof parsedExtIntegrations === 'object'
            ? parsedExtIntegrations
            : mockExternalIntegrationsByCustomer);
    const initialExtLogs = apiEnabled
        ? []
        : (Array.isArray(parsedExtLogs) && parsedExtLogs.length > 0
            ? parsedExtLogs
            : mockExternalSyncLogs);
    const initialExtPreview = apiEnabled
        ? null
        : (parsedExtPreview && typeof parsedExtPreview === 'object'
            ? parsedExtPreview
            : mockExternalSyncPreview);
    const initialGoogleProfiles = apiEnabled
        ? {}
        : (parsedGoogleProfiles && typeof parsedGoogleProfiles === 'object'
            ? parsedGoogleProfiles
            : mockGoogleBusinessProfiles);
    const initialExtractedBusinesses = apiEnabled
        ? {}
        : (parsedExtractedBusinesses && typeof parsedExtractedBusinesses === 'object'
            ? parsedExtractedBusinesses
            : mockExtractedBusinessesByCustomer);
    const initialScraperExecutions = apiEnabled
        ? {}
        : (parsedScraperExecutions && typeof parsedScraperExecutions === 'object'
            ? parsedScraperExecutions
            : mockScraperExecutionHistoryByCustomer);
    const initialMetaOnboarding = apiEnabled
        ? { appConfigured: false, wabaConnected: false, phoneVerified: false, webhookActive: false, status: 'Not Started' }
        : (parsedMetaOnboarding && typeof parsedMetaOnboarding === 'object'
            ? parsedMetaOnboarding
            : mockMetaTechPartnerInitialData);
    const initialBranding = { ...DEFAULT_BRANDING, ...(parsedBranding || {}) };
    applyBrandingCssVars(initialBranding);

    // Determine initial role cleanly
    const rawRole = parsedUser?.role || localStorage.getItem('role') || 'Super Admin';
    const initialRole = ROLE_MAP[normalizeRoleKey(rawRole)] || rawRole;

    const initialAccount = parsedAccount || (
        parsedUser
            ? (normalizeRoleKey(parsedUser.role) === 'SUPER_ADMIN' ? PLATFORM_ACCOUNT : initialCustomers[0])
            : null
    );

    return {
        role: initialRole,
        isAuthenticated: !!parsedUser,
        user: parsedUser,
        selectedAccount: initialAccount,
        customers: initialCustomers,
        walletTransactions: initialTransactions,
        messagePricing: initialPricing,
        leads: initialLeads,
        leadsMeta: { page: 1, limit: 50, total: Array.isArray(initialLeads) ? initialLeads.length : 0, totalPages: 1 },
        leadsLoading: false,
        contacts: initialContacts,
        leadSources: initialLeadSources,
        leadSourcesByCustomer: initialLeadSourcesByCustomer,
        buildDefaultSourcesForTenant,
        users: initialUsers,
        notifications: initialNotifications,
        metaAdsByCustomer: initialMetaAds,
        userPresenceStatus: 'Online',
        leadAutomationConfig: initialAutomation,
        externalIntegrationsByCustomer: initialExtIntegrations,
        externalSyncLogs: initialExtLogs,
        externalSyncPreview: initialExtPreview,
        googleBusinessProfilesByCustomer: initialGoogleProfiles,
        extractedBusinessesByCustomer: initialExtractedBusinesses,
        scraperExecutionHistoryByCustomer: initialScraperExecutions,
        metaTechPartnerOnboarding: initialMetaOnboarding,
        legalCompanyInfo: mockLegalCompanyInfo,
        branding: initialBranding,
        country: parsedUser?.country || initialAccount?.country || 'Global',
        statusFilter: 'All Stages',
        dateRange: { label: 'Last 30 Days', from: null, to: null },
        userId: parsedUser?.id || null,
        searchTerm: '',
        sidebarCollapsed: false,
        mobileMenuOpen: false,
        teamMember: 'All Operators',
        selectedLeadId: null,
        counselorId: parsedUser?.id || null,

        setRole: (role) => {
            const displayRole = ROLE_MAP[normalizeRoleKey(role)] || role;
            localStorage.setItem('role', displayRole);
            set({ role: displayRole });
        },

        setSelectedAccount: (account) => {
            if (account) {
                localStorage.setItem('demo_customer_account', JSON.stringify(account));
            } else {
                localStorage.removeItem('demo_customer_account');
            }
            set({
                selectedAccount: account,
                country: account?.country || 'Global',
            });
        },

        setUserPresenceStatus: (status) => set({ userPresenceStatus: status }),

        fetchBranding: async () => {
            if (!isApiAuthEnabled()) return get().branding;
            const res = await api.get('/settings/branding');
            if (res?.data) {
                const merged = { ...DEFAULT_BRANDING, ...res.data };
                applyBrandingCssVars(merged);
                set({ branding: merged });
                return merged;
            }
            return get().branding;
        },

        setBranding: async (nextBranding) => {
            if (normalizeRoleKey(get().role) !== 'SUPER_ADMIN') return;
            if (isApiAuthEnabled()) {
                const payload = {
                    ...(nextBranding?.appName ? { appName: nextBranding.appName } : {}),
                    ...(nextBranding?.companyName !== undefined ? { companyName: nextBranding.companyName } : {}),
                    ...(nextBranding?.tagline !== undefined ? { tagline: nextBranding.tagline } : {}),
                    ...(nextBranding?.primaryColor ? { primaryColor: nextBranding.primaryColor } : {}),
                    ...(nextBranding?.accentColor ? { accentColor: nextBranding.accentColor } : {}),
                    ...(nextBranding?.logoUrl !== undefined ? { logoUrl: nextBranding.logoUrl } : {}),
                    ...(nextBranding?.logoDataUrl !== undefined ? { logoDataUrl: nextBranding.logoDataUrl } : {}),
                };
                const res = await api.put('/settings/branding', payload);
                const merged = { ...DEFAULT_BRANDING, ...(nextBranding || {}), ...(res?.data || {}) };
                applyBrandingCssVars(merged);
                set({ branding: merged });
                return merged;
            }

            set((state) => {
                if (normalizeRoleKey(state.role) !== 'SUPER_ADMIN') return {};
                const merged = { ...DEFAULT_BRANDING, ...(nextBranding || {}) };
                localStorage.setItem('demo_branding', JSON.stringify(merged));
                applyBrandingCssVars(merged);
                return { branding: merged };
            });
        },

        resetBranding: async () => {
            if (normalizeRoleKey(get().role) !== 'SUPER_ADMIN') return;
            if (isApiAuthEnabled()) {
                await api.put('/settings/branding', {
                    appName: DEFAULT_BRANDING.appName,
                    tagline: DEFAULT_BRANDING.tagline,
                    primaryColor: DEFAULT_BRANDING.primaryColor,
                    accentColor: DEFAULT_BRANDING.accentColor,
                    logoUrl: null,
                });
                applyBrandingCssVars(DEFAULT_BRANDING);
                set({ branding: { ...DEFAULT_BRANDING } });
                return;
            }

            set((state) => {
                if (normalizeRoleKey(state.role) !== 'SUPER_ADMIN') return {};
                localStorage.removeItem('demo_branding');
                applyBrandingCssVars(DEFAULT_BRANDING);
                return { branding: { ...DEFAULT_BRANDING } };
            });
        },

        updateUserProfile: (updates) => {
            set((state) => {
                if (!state.user) return {};
                const nextUser = { ...state.user, ...updates };
                localStorage.setItem('user', JSON.stringify(nextUser));
                return { user: nextUser };
            });
        },

        fetchCustomers: async () => {
            if (!isApiAuthEnabled()) return get().customers;
            const roleKey = normalizeRoleKey(get().role);
            if (roleKey === 'SUPER_ADMIN') {
                const res = await api.get('/customers?limit=100');
                const normalized = Array.isArray(res?.data) ? res.data.map(normalizeApiCustomer) : [];
                set({ customers: normalized });
                return normalized;
            }
            const res = await api.get('/customers/current');
            const current = res?.data ? [normalizeApiCustomer(res.data)] : [];
            set({ customers: current });
            return current;
        },

        addCustomer: async (customerData) => {
            if (isApiAuthEnabled()) {
                const res = await api.post('/customers', {
                    companyName: customerData.companyName,
                    contactPerson: customerData.contactPerson,
                    email: customerData.email,
                    phone: customerData.phone,
                    country: customerData.country || 'Global',
                    industry: customerData.industry || 'General Business',
                    assignedSoftware: customerData.assignedSoftware,
                    planTier: customerData.planTier || 'Starter',
                    activeSeats: Number(customerData.activeSeats) || 1,
                    monthlyQuota: Number(customerData.monthlyQuotaCount ?? customerData.monthlyQuota) || 1000,
                });
                const created = normalizeApiCustomer(res?.data);
                set((state) => ({ customers: [created, ...state.customers] }));
                return created;
            }

            let created = null;
            set((state) => {
                const nextIndex = state.customers.length + 1;
                const id = `cust-${String(nextIndex).padStart(3, '0')}`;
                const cleanCode = (customerData.companyName || 'CUST')
                    .replace(/[^A-Za-z0-9]/g, '')
                    .slice(0, 4)
                    .toUpperCase() || 'CUST';

                created = {
                    id,
                    workspaceCode: `${cleanCode}-WA-${String(nextIndex).padStart(2, '0')}`,
                    activeSeats: Number(customerData.activeSeats) || 5,
                    contactsCount: Number(customerData.contactsCount) || 0,
                    leadsCount: Number(customerData.leadsCount) || 0,
                    conversionsCount: Number(customerData.conversionsCount) || 0,
                    messagesSent: Number(customerData.messagesSent) || 0,
                    monthlyQuotaCount: Number(customerData.monthlyQuotaCount) || 50000,
                    monthlyQuota: `${(Number(customerData.monthlyQuotaCount) || 50000).toLocaleString()} msgs`,
                    walletBalance: Number(customerData.walletBalance) || 250,
                    monthlySpend: Number(customerData.monthlySpend) || 0,
                    country: customerData.country || 'USA',
                    industry: customerData.industry || 'General Business',
                    whatsappNumber: customerData.phone,
                    adminEmail: customerData.email,
                    monthlyPerformance: [
                        { month: 'Jun', leads: 10, conversions: 2, messages: 400 },
                        { month: 'Jul', leads: 14, conversions: 3, messages: 620 },
                        { month: 'Aug', leads: 18, conversions: 4, messages: 810 },
                        { month: 'Sep', leads: 22, conversions: 6, messages: 950 },
                        { month: 'Oct', leads: 25, conversions: 7, messages: 1120 },
                        { month: 'Nov', leads: 29, conversions: 8, messages: 1340 },
                    ],
                    recentLeads: [],
                    recentActivity: [
                        { id: `act-${Date.now()}`, action: 'Customer workspace provisioned', time: 'Just now', actor: state.user?.name || 'Super Admin' },
                    ],
                    reselling: {
                        product: customerData.assignedSoftware,
                        plan: customerData.planTier || 'Pro',
                        monthlyPrice: Number(customerData.monthlyPrice) || 199,
                        activationDate: customerData.activationDate || new Date().toISOString().split('T')[0],
                        billingCycle: customerData.billingCycle || 'Monthly',
                        status: customerData.status || 'Active',
                    },
                    ...customerData,
                };
                const nextCustomers = [created, ...state.customers];
                localStorage.setItem('demo_customers', JSON.stringify(nextCustomers));
                return { customers: nextCustomers };
            });
            return created;
        },

        updateCustomer: async (id, updates) => {
            if (isApiAuthEnabled()) {
                const res = await api.patch(`/customers/${id}`, {
                    ...(updates.companyName !== undefined ? { companyName: updates.companyName } : {}),
                    ...(updates.contactPerson !== undefined ? { contactPerson: updates.contactPerson } : {}),
                    ...(updates.email !== undefined ? { email: updates.email } : {}),
                    ...(updates.phone !== undefined ? { phone: updates.phone } : {}),
                    ...(updates.country !== undefined ? { country: updates.country } : {}),
                    ...(updates.industry !== undefined ? { industry: updates.industry } : {}),
                    ...(updates.assignedSoftware !== undefined ? { assignedSoftware: updates.assignedSoftware } : {}),
                    ...(updates.planTier !== undefined ? { planTier: updates.planTier } : {}),
                    ...(updates.activeSeats !== undefined ? { activeSeats: Number(updates.activeSeats) } : {}),
                    ...(updates.monthlyQuotaCount !== undefined
                        ? { monthlyQuota: Number(updates.monthlyQuotaCount) }
                        : {}),
                });
                const updated = normalizeApiCustomer(res?.data);
                set((state) => ({
                    customers: state.customers.map((c) => (c.id === id ? updated : c)),
                    selectedAccount: state.selectedAccount?.id === id ? updated : state.selectedAccount,
                }));
                return updated;
            }

            set((state) => {
                const nextCustomers = state.customers.map((cust) => {
                    if (cust.id !== id) return cust;
                    const merged = {
                        ...cust,
                        ...updates,
                        whatsappNumber: updates.phone ?? cust.whatsappNumber,
                        adminEmail: updates.email ?? cust.adminEmail,
                        monthlyQuota: updates.monthlyQuotaCount
                            ? `${Number(updates.monthlyQuotaCount).toLocaleString()} msgs`
                            : cust.monthlyQuota,
                    };
                    return merged;
                });
                localStorage.setItem('demo_customers', JSON.stringify(nextCustomers));
                const nextSelected = state.selectedAccount?.id === id
                    ? nextCustomers.find((c) => c.id === id) || state.selectedAccount
                    : state.selectedAccount;
                if (nextSelected && state.selectedAccount?.id === id) {
                    localStorage.setItem('demo_customer_account', JSON.stringify(nextSelected));
                }
                return { customers: nextCustomers, selectedAccount: nextSelected };
            });
        },

        setCustomerStatus: async (id, status) => {
            if (isApiAuthEnabled()) {
                const res = await api.patch(`/customers/${id}/status`, { status });
                const updated = normalizeApiCustomer(res?.data);
                set((state) => ({
                    customers: state.customers.map((c) => (c.id === id ? updated : c)),
                    selectedAccount: state.selectedAccount?.id === id ? updated : state.selectedAccount,
                }));
                return updated;
            }

            set((state) => {
                const nextCustomers = state.customers.map((cust) => {
                    if (cust.id !== id) return cust;
                    return {
                        ...cust,
                        status,
                        reselling: cust.reselling ? { ...cust.reselling, status } : cust.reselling,
                        recentActivity: [
                            {
                                id: `act-${Date.now()}`,
                                action: `Account status changed to ${status}`,
                                time: 'Just now',
                                actor: state.user?.name || 'Super Admin',
                            },
                            ...(cust.recentActivity || []),
                        ],
                    };
                });
                localStorage.setItem('demo_customers', JSON.stringify(nextCustomers));
                const nextSelected = state.selectedAccount?.id === id
                    ? nextCustomers.find((c) => c.id === id) || state.selectedAccount
                    : state.selectedAccount;
                if (nextSelected && state.selectedAccount?.id === id) {
                    localStorage.setItem('demo_customer_account', JSON.stringify(nextSelected));
                }
                return { customers: nextCustomers, selectedAccount: nextSelected };
            });
        },

        updateCustomerReselling: async (id, resellingUpdates) => {
            if (isApiAuthEnabled()) {
                const res = await api.patch(`/customers/${id}/reselling`, {
                    resellingConfig: resellingUpdates,
                });
                const updated = normalizeApiCustomer(res?.data);
                set((state) => ({
                    customers: state.customers.map((c) => (c.id === id ? updated : c)),
                    selectedAccount: state.selectedAccount?.id === id ? updated : state.selectedAccount,
                }));
                return updated;
            }

            set((state) => {
                const nextCustomers = state.customers.map((cust) => {
                    if (cust.id !== id) return cust;
                    return {
                        ...cust,
                        assignedSoftware: resellingUpdates.product || cust.assignedSoftware,
                        planTier: resellingUpdates.plan || cust.planTier,
                        reselling: {
                            ...(cust.reselling || {}),
                            ...resellingUpdates,
                        },
                        recentActivity: [
                            {
                                id: `act-${Date.now()}`,
                                action: `Software reselling updated (${resellingUpdates.product || cust.assignedSoftware})`,
                                time: 'Just now',
                                actor: state.user?.name || 'Super Admin',
                            },
                            ...(cust.recentActivity || []),
                        ],
                    };
                });
                localStorage.setItem('demo_customers', JSON.stringify(nextCustomers));
                const nextSelected = state.selectedAccount?.id === id
                    ? nextCustomers.find((c) => c.id === id) || state.selectedAccount
                    : state.selectedAccount;
                if (nextSelected && state.selectedAccount?.id === id) {
                    localStorage.setItem('demo_customer_account', JSON.stringify(nextSelected));
                }
                return { customers: nextCustomers, selectedAccount: nextSelected };
            });
        },

        fetchWallet: async () => {
            if (!isApiAuthEnabled()) return null;
            const [walletRes, txRes] = await Promise.all([
                api.get('/wallet'),
                api.get('/wallet/transactions?limit=100'),
            ]);
            const w = walletRes?.data;
            const txList = Array.isArray(txRes?.data) ? txRes.data.map(normalizeApiTransaction) : [];
            set((state) => {
                const nextPricing = mergePricingFromApi(w?.pricing, state.messagePricing);
                const updatedFields = w
                    ? {
                          walletBalance: Number(w.walletBalance ?? 0),
                          reservedBalance: Number(w.reservedBalance ?? 0),
                          monthlySpend: Number(w.monthlySpend ?? 0),
                          autoRechargeEnabled: Boolean(w.autoRechargeEnabled),
                          autoRechargeThreshold: Number(w.autoRechargeThreshold ?? 100),
                          autoRechargeAmount: Number(w.autoRechargeAmount ?? 250),
                          monthlySpendCap: Number(w.monthlySpendCap ?? 1000),
                          autoPauseOnZeroBalance: Boolean(w.autoPauseOnZero),
                      }
                    : {};
                const nextCustomers = w
                    ? state.customers.map((c) =>
                          c.id === w.customerId ? { ...c, ...updatedFields } : c
                      )
                    : state.customers;
                const nextSelected =
                    w && state.selectedAccount?.id === w.customerId
                        ? { ...state.selectedAccount, ...updatedFields }
                        : state.selectedAccount;
                return {
                    walletTransactions: txList,
                    messagePricing: nextPricing,
                    customers: nextCustomers,
                    selectedAccount: nextSelected,
                };
            });
            return w;
        },

        fetchBillingOverview: async () => {
            if (!isApiAuthEnabled()) return null;
            const res = await api.get('/billing/overview');
            const overview = res?.data;
            if (!overview) return null;
            set((state) => {
                const nextPricing = mergePricingFromApi(overview.pricing, state.messagePricing);
                const txList = Array.isArray(overview.recentTransactions)
                    ? overview.recentTransactions.map(normalizeApiTransaction)
                    : state.walletTransactions;
                const apiCustomersMap = new Map(
                    (overview.customers || []).map((c) => [c.id, normalizeApiCustomer(c)])
                );
                const nextCustomers =
                    state.customers.length > 0
                        ? state.customers.map((c) =>
                              apiCustomersMap.has(c.id) ? { ...c, ...apiCustomersMap.get(c.id) } : c
                          )
                        : Array.from(apiCustomersMap.values());
                return {
                    customers: nextCustomers,
                    walletTransactions: txList,
                    messagePricing: nextPricing,
                };
            });
            return overview;
        },

        // Phase 04: Customer Wallet, Usage Deduction & Billing Actions
        rechargeCustomerWallet: async ({ customerId, amount, paymentMethod, simulateFailure = false, note = '', currency = 'INR' }) => {
            const numericAmount = Number(Number(amount).toFixed(2));
            if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
                return { ok: false, error: 'Enter a valid recharge amount greater than 0.' };
            }

            if (isApiAuthEnabled()) {
                try {
                    const intentRes = await api.post('/wallet/recharge-intent', {
                        amount: numericAmount,
                        paymentMethod,
                        currency,
                    });
                    const intent = intentRes?.data;
                    if (intent?.gateway === 'razorpay' && intent?.orderId && intent?.keyId) {
                        return {
                            ok: true,
                            requiresRazorpayCheckout: true,
                            order: intent,
                        };
                    }
                    const webhookRes = await api.post('/wallet/webhook', {
                        customerId,
                        gatewayReference: intent.gatewayReference,
                        amount: numericAmount,
                        paymentMethod,
                        status: simulateFailure ? 'Failed' : 'Success',
                        note: note || undefined,
                    });
                    await get().fetchWallet();
                    const txn = normalizeApiTransaction(webhookRes?.data?.transaction);
                    if (simulateFailure) {
                        return {
                            ok: false,
                            error: 'Payment failed in gateway check. Wallet balance was not changed.',
                            transaction: txn,
                        };
                    }
                    return {
                        ok: true,
                        transaction: txn,
                        newBalance: txn?.balanceAfter,
                    };
                } catch (err) {
                    return { ok: false, error: err?.message || 'Recharge failed.' };
                }
            }

            let result = { ok: false, error: 'Customer account not found.' };

            set((state) => {
                const targetCustomer = state.customers.find((c) => c.id === customerId);
                if (!targetCustomer) return {};

                const now = new Date();
                const dateStr = now.toISOString().split('T')[0];
                const timeStr = `${dateStr} ${now.toTimeString().slice(0, 5)}`;
                const currentBalance = Number(targetCustomer.walletBalance) || 0;
                const txnId = `TXN-${Math.floor(10000 + Math.random() * 89999)}`;

                if (simulateFailure) {
                    const failedTxn = {
                        id: txnId,
                        customerId: targetCustomer.id,
                        customerName: targetCustomer.companyName,
                        date: dateStr,
                        timestamp: timeStr,
                        type: 'Recharge',
                        category: null,
                        quantity: null,
                        unitPrice: null,
                        amount: numericAmount,
                        balanceAfter: currentBalance,
                        status: 'Failed',
                        paymentMethod: paymentMethod || 'Demo Card •••• 4242',
                        invoiceNumber: null,
                        actor: state.user?.name || targetCustomer.contactPerson,
                        note: note || 'Simulated payment declined by demo gateway. Wallet balance unchanged.',
                    };
                    const nextTransactions = [failedTxn, ...state.walletTransactions];
                    localStorage.setItem('demo_wallet_transactions', JSON.stringify(nextTransactions));
                    result = {
                        ok: false,
                        transaction: failedTxn,
                        newBalance: currentBalance,
                        error: failedTxn.note,
                    };
                    return { walletTransactions: nextTransactions };
                }

                const newBalance = Number((currentBalance + numericAmount).toFixed(2));
                const invoiceNumber = `INV-${now.getFullYear()}-${Math.floor(1200 + Math.random() * 8799)}`;
                const successTxn = {
                    id: txnId,
                    customerId: targetCustomer.id,
                    customerName: targetCustomer.companyName,
                    date: dateStr,
                    timestamp: timeStr,
                    type: 'Recharge',
                    category: null,
                    quantity: null,
                    unitPrice: null,
                    amount: numericAmount,
                    balanceAfter: newBalance,
                    status: 'Success',
                    paymentMethod: paymentMethod || 'Demo Card •••• 4242',
                    invoiceNumber,
                    actor: state.user?.name || targetCustomer.contactPerson,
                    note: note || `Wallet recharged via ${paymentMethod || 'Demo Payment Gateway'}`,
                };

                const nextCustomers = state.customers.map((cust) => {
                    if (cust.id !== customerId) return cust;
                    return {
                        ...cust,
                        walletBalance: newBalance,
                        recentActivity: [
                            {
                                id: `act-${Date.now()}`,
                                action: `Wallet recharged +$${numericAmount.toFixed(2)} (${invoiceNumber})`,
                                time: 'Just now',
                                actor: state.user?.name || cust.contactPerson,
                            },
                            ...(cust.recentActivity || []),
                        ],
                    };
                });

                const nextTransactions = [successTxn, ...state.walletTransactions];
                localStorage.setItem('demo_customers', JSON.stringify(nextCustomers));
                localStorage.setItem('demo_wallet_transactions', JSON.stringify(nextTransactions));

                const nextSelected = state.selectedAccount?.id === customerId
                    ? nextCustomers.find((c) => c.id === customerId) || state.selectedAccount
                    : state.selectedAccount;
                if (nextSelected && state.selectedAccount?.id === customerId) {
                    localStorage.setItem('demo_customer_account', JSON.stringify(nextSelected));
                }

                result = {
                    ok: true,
                    transaction: successTxn,
                    newBalance,
                };
                return {
                    customers: nextCustomers,
                    walletTransactions: nextTransactions,
                    selectedAccount: nextSelected,
                };
            });

            return result;
        },

        simulateMessageDeduction: ({ customerId, category, quantity, note = '' }) => {
            const qty = Math.floor(Number(quantity));
            if (!Number.isFinite(qty) || qty <= 0) {
                return { ok: false, error: 'Enter a message quantity greater than 0.' };
            }

            let result = { ok: false, error: 'Unable to process message deduction.' };

            set((state) => {
                const targetCustomer = state.customers.find((c) => c.id === customerId);
                const rateObj = state.messagePricing?.[category];
                if (!targetCustomer || !rateObj) {
                    result = { ok: false, error: 'Invalid customer or message category selected.' };
                    return {};
                }

                const unitPrice = Number(rateObj.unitPrice) || 0;
                const totalCost = Number((qty * unitPrice).toFixed(2));
                const currentBalance = Number(targetCustomer.walletBalance) || 0;
                const now = new Date();
                const dateStr = now.toISOString().split('T')[0];
                const timeStr = `${dateStr} ${now.toTimeString().slice(0, 5)}`;
                const txnId = `TXN-${Math.floor(10000 + Math.random() * 89999)}`;

                if (totalCost > currentBalance) {
                    const blockedTxn = {
                        id: txnId,
                        customerId: targetCustomer.id,
                        customerName: targetCustomer.companyName,
                        date: dateStr,
                        timestamp: timeStr,
                        type: 'Deduction',
                        category,
                        quantity: qty,
                        unitPrice,
                        amount: totalCost,
                        balanceAfter: currentBalance,
                        status: 'Failed',
                        paymentMethod: 'Wallet Balance',
                        invoiceNumber: null,
                        actor: 'Billing Guard (Demo)',
                        note: `Insufficient balance: required $${totalCost.toFixed(2)}, available $${currentBalance.toFixed(2)}`,
                    };
                    const nextTransactions = [blockedTxn, ...state.walletTransactions];
                    localStorage.setItem('demo_wallet_transactions', JSON.stringify(nextTransactions));
                    result = {
                        ok: false,
                        transaction: blockedTxn,
                        required: totalCost,
                        available: currentBalance,
                        error: `Insufficient wallet balance ($${currentBalance.toFixed(2)} available, $${totalCost.toFixed(2)} required). Please recharge wallet first.`,
                    };
                    return { walletTransactions: nextTransactions };
                }

                const newBalance = Number((currentBalance - totalCost).toFixed(2));
                const nextMessagesSent = (Number(targetCustomer.messagesSent) || 0) + qty;
                const nextMonthlySpend = Number(((Number(targetCustomer.monthlySpend) || 0) + totalCost).toFixed(2));

                const deductionTxn = {
                    id: txnId,
                    customerId: targetCustomer.id,
                    customerName: targetCustomer.companyName,
                    date: dateStr,
                    timestamp: timeStr,
                    type: 'Deduction',
                    category,
                    quantity: qty,
                    unitPrice,
                    amount: totalCost,
                    balanceAfter: newBalance,
                    status: 'Success',
                    paymentMethod: 'Wallet Balance',
                    invoiceNumber: null,
                    actor: state.user?.name || 'Usage Simulator (Demo)',
                    note: note || `Simulated ${category} batch (${qty.toLocaleString()} msgs @ $${unitPrice.toFixed(3)})`,
                };

                const nextCustomers = state.customers.map((cust) => {
                    if (cust.id !== customerId) return cust;
                    return {
                        ...cust,
                        walletBalance: newBalance,
                        messagesSent: nextMessagesSent,
                        monthlySpend: nextMonthlySpend,
                        recentActivity: [
                            {
                                id: `act-${Date.now()}`,
                                action: `${category} usage simulated (${qty.toLocaleString()} msgs, -$${totalCost.toFixed(2)})`,
                                time: 'Just now',
                                actor: state.user?.name || 'System',
                            },
                            ...(cust.recentActivity || []),
                        ],
                    };
                });

                const nextTransactions = [deductionTxn, ...state.walletTransactions];
                localStorage.setItem('demo_customers', JSON.stringify(nextCustomers));
                localStorage.setItem('demo_wallet_transactions', JSON.stringify(nextTransactions));

                const nextSelected = state.selectedAccount?.id === customerId
                    ? nextCustomers.find((c) => c.id === customerId) || state.selectedAccount
                    : state.selectedAccount;
                if (nextSelected && state.selectedAccount?.id === customerId) {
                    localStorage.setItem('demo_customer_account', JSON.stringify(nextSelected));
                }

                result = {
                    ok: true,
                    transaction: deductionTxn,
                    newBalance,
                };
                return {
                    customers: nextCustomers,
                    walletTransactions: nextTransactions,
                    selectedAccount: nextSelected,
                };
            });

            return result;
        },

        adjustCustomerWallet: async ({ customerId, type, amount, reason }) => {
            const numericAmount = Number(Number(amount).toFixed(2));
            const cleanReason = String(reason || '').trim();
            if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
                return { ok: false, error: 'Adjustment amount must be greater than $0.00.' };
            }
            if (!cleanReason) {
                return { ok: false, error: 'Please provide a reason for the manual adjustment.' };
            }
            if (type !== 'Credit' && type !== 'Debit') {
                return { ok: false, error: 'Invalid adjustment type.' };
            }

            if (isApiAuthEnabled()) {
                try {
                    const res = await api.post('/billing/adjust', {
                        customerId,
                        type,
                        amount: numericAmount,
                        note: cleanReason,
                    });
                    await get().fetchBillingOverview();
                    const txn = normalizeApiTransaction(res?.data);
                    return { ok: true, transaction: txn, newBalance: txn?.balanceAfter };
                } catch (err) {
                    return { ok: false, error: err?.message || 'Wallet adjustment failed.' };
                }
            }

            let result = { ok: false, error: 'Customer account not found.' };

            set((state) => {
                const targetCustomer = state.customers.find((c) => c.id === customerId);
                if (!targetCustomer) return {};

                const currentBalance = Number(targetCustomer.walletBalance) || 0;
                if (type === 'Debit' && numericAmount > currentBalance) {
                    result = {
                        ok: false,
                        error: `Cannot debit $${numericAmount.toFixed(2)} — available balance is $${currentBalance.toFixed(2)}.`,
                    };
                    return {};
                }

                const newBalance = type === 'Credit'
                    ? Number((currentBalance + numericAmount).toFixed(2))
                    : Number((currentBalance - numericAmount).toFixed(2));

                const now = new Date();
                const dateStr = now.toISOString().split('T')[0];
                const timeStr = `${dateStr} ${now.toTimeString().slice(0, 5)}`;
                const txn = {
                    id: `TXN-${Math.floor(10000 + Math.random() * 89999)}`,
                    customerId: targetCustomer.id,
                    customerName: targetCustomer.companyName,
                    date: dateStr,
                    timestamp: timeStr,
                    type,
                    category: null,
                    quantity: null,
                    unitPrice: null,
                    amount: numericAmount,
                    balanceAfter: newBalance,
                    status: 'Success',
                    paymentMethod: 'Manual Adjustment',
                    invoiceNumber: type === 'Credit' ? `CRN-${now.getFullYear()}-${Math.floor(100 + Math.random() * 899)}` : null,
                    actor: state.user?.name || 'Super Admin',
                    note: cleanReason,
                };

                const nextCustomers = state.customers.map((cust) => {
                    if (cust.id !== customerId) return cust;
                    return {
                        ...cust,
                        walletBalance: newBalance,
                        recentActivity: [
                            {
                                id: `act-${Date.now()}`,
                                action: `Manual ${type.toLowerCase()} ${type === 'Credit' ? '+' : '-'}$${numericAmount.toFixed(2)}: ${cleanReason}`,
                                time: 'Just now',
                                actor: state.user?.name || 'Super Admin',
                            },
                            ...(cust.recentActivity || []),
                        ],
                    };
                });

                const nextTransactions = [txn, ...state.walletTransactions];
                localStorage.setItem('demo_customers', JSON.stringify(nextCustomers));
                localStorage.setItem('demo_wallet_transactions', JSON.stringify(nextTransactions));

                const nextSelected = state.selectedAccount?.id === customerId
                    ? nextCustomers.find((c) => c.id === customerId) || state.selectedAccount
                    : state.selectedAccount;
                if (nextSelected && state.selectedAccount?.id === customerId) {
                    localStorage.setItem('demo_customer_account', JSON.stringify(nextSelected));
                }

                result = { ok: true, transaction: txn, newBalance };
                return {
                    customers: nextCustomers,
                    walletTransactions: nextTransactions,
                    selectedAccount: nextSelected,
                };
            });

            return result;
        },

        holdCustomerWalletBalance: ({ customerId, campaignId, amount, category = 'Marketing', note = '' }) => {
            const holdAmount = Number(Number(amount).toFixed(2));
            if (!Number.isFinite(holdAmount) || holdAmount < 0) {
                return { ok: false, error: 'Invalid wallet hold amount.' };
            }
            if (holdAmount === 0) return { ok: true, reservedBalance: 0 };

            let result = { ok: false, error: 'Customer account not found.' };
            set((state) => {
                const targetCustomer = state.customers.find((c) => c.id === customerId);
                if (!targetCustomer) return {};
                const available = Number(targetCustomer.walletBalance) || 0;
                const currentReserved = Number(targetCustomer.reservedBalance) || 0;
                if (holdAmount > available) {
                    result = {
                        ok: false,
                        required: holdAmount,
                        available,
                        error: `Insufficient wallet balance ($${available.toFixed(2)} available, $${holdAmount.toFixed(2)} required to reserve campaign). Campaign paused.`,
                    };
                    return {};
                }
                const nextAvailable = Number((available - holdAmount).toFixed(2));
                const nextReserved = Number((currentReserved + holdAmount).toFixed(2));
                const now = new Date();
                const dateStr = now.toISOString().split('T')[0];
                const timeStr = `${dateStr} ${now.toTimeString().slice(0, 5)}`;
                const holdTxn = {
                    id: `TXN-${Math.floor(10000 + Math.random() * 89999)}`,
                    customerId: targetCustomer.id,
                    customerName: targetCustomer.companyName,
                    date: dateStr,
                    timestamp: timeStr,
                    type: 'Hold',
                    category,
                    campaignId,
                    quantity: null,
                    unitPrice: null,
                    amount: holdAmount,
                    balanceAfter: nextAvailable,
                    status: 'Held',
                    paymentMethod: 'Wallet Reserve',
                    invoiceNumber: null,
                    actor: state.user?.name || 'Campaign Billing Guard',
                    note: note || `Reserved funds for campaign ${campaignId}`,
                };

                const nextCustomers = state.customers.map((cust) =>
                    cust.id === customerId
                        ? { ...cust, walletBalance: nextAvailable, reservedBalance: nextReserved }
                        : cust
                );
                const nextTransactions = [holdTxn, ...state.walletTransactions];
                localStorage.setItem('demo_customers', JSON.stringify(nextCustomers));
                localStorage.setItem('demo_wallet_transactions', JSON.stringify(nextTransactions));
                const nextSelected = state.selectedAccount?.id === customerId
                    ? nextCustomers.find((c) => c.id === customerId) || state.selectedAccount
                    : state.selectedAccount;
                if (nextSelected && state.selectedAccount?.id === customerId) {
                    localStorage.setItem('demo_customer_account', JSON.stringify(nextSelected));
                }
                result = { ok: true, transaction: holdTxn, newBalance: nextAvailable, reservedBalance: nextReserved };
                return { customers: nextCustomers, walletTransactions: nextTransactions, selectedAccount: nextSelected };
            });
            return result;
        },

        releaseCustomerWalletHold: ({ customerId, campaignId, heldAmount = 0, spentAmount = 0, category = 'Marketing', deliveredCount = 0, note = '' }) => {
            const held = Number(Number(heldAmount).toFixed(2));
            const spent = Number(Math.min(held, Number(spentAmount) || 0).toFixed(2));
            const refunded = Number(Math.max(0, held - spent).toFixed(2));
            let result = { ok: false };

            set((state) => {
                const targetCustomer = state.customers.find((c) => c.id === customerId);
                if (!targetCustomer) return {};
                const available = Number(targetCustomer.walletBalance) || 0;
                const currentReserved = Number(targetCustomer.reservedBalance) || 0;
                const nextReserved = Number(Math.max(0, currentReserved - held).toFixed(2));
                const nextAvailable = Number((available + refunded).toFixed(2));
                const now = new Date();
                const dateStr = now.toISOString().split('T')[0];
                const timeStr = `${dateStr} ${now.toTimeString().slice(0, 5)}`;
                const addedTxns = [];

                if (spent > 0) {
                    addedTxns.push({
                        id: `TXN-${Math.floor(10000 + Math.random() * 89999)}`,
                        customerId: targetCustomer.id,
                        customerName: targetCustomer.companyName,
                        date: dateStr,
                        timestamp: timeStr,
                        type: 'Deduction',
                        category,
                        campaignId,
                        quantity: deliveredCount,
                        unitPrice: deliveredCount > 0 ? Number((spent / deliveredCount).toFixed(4)) : null,
                        amount: spent,
                        balanceAfter: Number((nextAvailable).toFixed(2)),
                        status: 'Success',
                        paymentMethod: 'Wallet Reserve Settlement',
                        invoiceNumber: null,
                        actor: 'Billing Settlement (Demo)',
                        note: note || `Settled ${deliveredCount} delivered campaign messages for ${campaignId}`,
                    });
                }
                if (refunded > 0) {
                    addedTxns.push({
                        id: `TXN-${Math.floor(10000 + Math.random() * 89999)}`,
                        customerId: targetCustomer.id,
                        customerName: targetCustomer.companyName,
                        date: dateStr,
                        timestamp: timeStr,
                        type: 'Release',
                        category,
                        campaignId,
                        quantity: null,
                        unitPrice: null,
                        amount: refunded,
                        balanceAfter: nextAvailable,
                        status: 'Released',
                        paymentMethod: 'Unused Campaign Hold Refund',
                        invoiceNumber: null,
                        actor: 'Billing Settlement (Demo)',
                        note: `Released unused hold back to available balance for ${campaignId}`,
                    });
                }

                const nextCustomers = state.customers.map((cust) =>
                    cust.id === customerId
                        ? {
                              ...cust,
                              walletBalance: nextAvailable,
                              reservedBalance: nextReserved,
                              messagesSent: (Number(cust.messagesSent) || 0) + (Number(deliveredCount) || 0),
                              monthlySpend: Number(((Number(cust.monthlySpend) || 0) + spent).toFixed(2)),
                          }
                        : cust
                );
                const nextTransactions = [...addedTxns, ...state.walletTransactions];
                localStorage.setItem('demo_customers', JSON.stringify(nextCustomers));
                localStorage.setItem('demo_wallet_transactions', JSON.stringify(nextTransactions));
                const nextSelected = state.selectedAccount?.id === customerId
                    ? nextCustomers.find((c) => c.id === customerId) || state.selectedAccount
                    : state.selectedAccount;
                if (nextSelected && state.selectedAccount?.id === customerId) {
                    localStorage.setItem('demo_customer_account', JSON.stringify(nextSelected));
                }
                result = { ok: true, newBalance: nextAvailable, reservedBalance: nextReserved, spent, refunded };
                return { customers: nextCustomers, walletTransactions: nextTransactions, selectedAccount: nextSelected };
            });
            return result;
        },

        updateWalletAutomationSettings: async ({ customerId, autoRechargeEnabled, autoRechargeThreshold, autoRechargeAmount, monthlySpendCap, autoPauseOnZeroBalance }) => {
            if (isApiAuthEnabled()) {
                await api.put('/wallet/automation-settings', {
                    ...(autoRechargeEnabled !== undefined ? { autoRechargeEnabled: Boolean(autoRechargeEnabled) } : {}),
                    ...(Number(autoRechargeThreshold) >= 0 ? { autoRechargeThreshold: Number(autoRechargeThreshold) } : {}),
                    ...(Number(autoRechargeAmount) >= 1 ? { autoRechargeAmount: Number(autoRechargeAmount) } : {}),
                    ...(Number(monthlySpendCap) >= 0 ? { monthlySpendCap: Number(monthlySpendCap) } : {}),
                    ...(autoPauseOnZeroBalance !== undefined ? { autoPauseOnZero: Boolean(autoPauseOnZeroBalance) } : {}),
                });
                await get().fetchWallet();
                return;
            }

            set((state) => {
                const nextCustomers = state.customers.map((cust) => {
                    if (cust.id !== customerId) return cust;
                    return {
                        ...cust,
                        autoRechargeEnabled: autoRechargeEnabled !== undefined ? Boolean(autoRechargeEnabled) : cust.autoRechargeEnabled,
                        autoRechargeThreshold: Number(autoRechargeThreshold) >= 0 ? Number(autoRechargeThreshold) : cust.autoRechargeThreshold,
                        autoRechargeAmount: Number(autoRechargeAmount) >= 10 ? Number(autoRechargeAmount) : cust.autoRechargeAmount,
                        monthlySpendCap: Number(monthlySpendCap) >= 0 ? Number(monthlySpendCap) : cust.monthlySpendCap,
                        autoPauseOnZeroBalance: autoPauseOnZeroBalance !== undefined ? Boolean(autoPauseOnZeroBalance) : cust.autoPauseOnZeroBalance,
                    };
                });
                localStorage.setItem('demo_customers', JSON.stringify(nextCustomers));
                const nextSelected = state.selectedAccount?.id === customerId
                    ? nextCustomers.find((c) => c.id === customerId) || state.selectedAccount
                    : state.selectedAccount;
                if (nextSelected && state.selectedAccount?.id === customerId) {
                    localStorage.setItem('demo_customer_account', JSON.stringify(nextSelected));
                }
                return { customers: nextCustomers, selectedAccount: nextSelected };
            });
        },

        updateMessagePricing: async (pricingUpdates) => {
            if (isApiAuthEnabled()) {
                if (normalizeRoleKey(get().role) !== 'SUPER_ADMIN') return;
                const entries = Object.entries(pricingUpdates || {});
                for (const [category, val] of entries) {
                    const unitPrice = Number(val?.unitPrice ?? val);
                    if (Number.isFinite(unitPrice) && unitPrice >= 0) {
                        await api.put('/billing/pricing', { category, unitPrice });
                    }
                }
                await get().fetchBillingOverview();
                return;
            }

            set((state) => {
                if (normalizeRoleKey(state.role) !== 'SUPER_ADMIN') return {};
                const nextPricing = { ...state.messagePricing };
                Object.keys(mockMessagePricing).forEach((cat) => {
                    const incoming = pricingUpdates?.[cat];
                    const parsedRate = Number(incoming?.unitPrice ?? incoming);
                    nextPricing[cat] = {
                        ...mockMessagePricing[cat],
                        ...(state.messagePricing?.[cat] || {}),
                        unitPrice: Number.isFinite(parsedRate) && parsedRate >= 0
                            ? Number(parsedRate.toFixed(4))
                            : mockMessagePricing[cat].unitPrice,
                    };
                });
                localStorage.setItem('demo_message_pricing', JSON.stringify(nextPricing));
                return { messagePricing: nextPricing };
            });
        },

        resetMessagePricing: () => {
            localStorage.removeItem('demo_message_pricing');
            set({ messagePricing: mockMessagePricing });
        },

        fetchLeads: async (params = {}) => {
            if (!isApiAuthEnabled()) {
                const items = get().leads || [];
                set({ leadsMeta: { page: 1, limit: items.length || 50, total: items.length, totalPages: 1 }, leadsLoading: false });
                return items;
            }
            set({ leadsLoading: true });
            try {
                const qs = new URLSearchParams();
                qs.set('page', String(params.page || 1));
                qs.set('limit', String(params.limit || 50));
                if (params.search) qs.set('search', params.search);
                if (params.stage) qs.set('stage', toApiStage(params.stage));
                if (params.source) qs.set('source', params.source);
                if (params.assignedTo) qs.set('assignedTo', params.assignedTo);
                if (params.createdByUserId) qs.set('createdByUserId', params.createdByUserId);
                if (params.unassignedOnly) qs.set('unassignedOnly', 'true');
                if (params.customerId && params.customerId !== 'All') qs.set('customerId', params.customerId);

                const res = await api.get(`/leads?${qs.toString()}`);
                const normalized = Array.isArray(res?.data) ? res.data.map(normalizeApiLead) : [];
                const meta = res?.meta || { page: Number(params.page || 1), limit: Number(params.limit || 50), total: normalized.length, totalPages: 1 };
                set({ leads: normalized, leadsMeta: meta, leadsLoading: false });
                return normalized;
            } catch (err) {
                set({ leadsLoading: false });
                throw err;
            }
        },

        fetchContacts: async () => {
            if (!isApiAuthEnabled()) return get().contacts;
            const firstRes = await api.get('/contacts?page=1&limit=100');
            const allRows = Array.isArray(firstRes?.data) ? [...firstRes.data] : [];
            const totalPages = Math.min(Number(firstRes?.meta?.totalPages) || 1, 50);
            for (let page = 2; page <= totalPages; page += 1) {
                const nextRes = await api.get(`/contacts?page=${page}&limit=100`);
                if (Array.isArray(nextRes?.data) && nextRes.data.length > 0) {
                    allRows.push(...nextRes.data);
                }
            }
            const normalized = allRows.map(normalizeApiContact);
            set({ contacts: normalized });
            return normalized;
        },

        addContact: async (contactData) => {
            const normalizedPhone = normalizePhoneToE164(contactData.phone) || String(contactData.phone || '').trim();
            if (isApiAuthEnabled()) {
                const res = await api.post('/contacts', {
                    ...(contactData.customerId ? { customerId: contactData.customerId } : {}),
                    name: String(contactData.name || '').trim(),
                    phone: normalizedPhone,
                    ...(contactData.email ? { email: String(contactData.email).trim() } : {}),
                    ...(contactData.companyName ? { companyName: String(contactData.companyName).trim() } : {}),
                    channel: contactData.channel || 'WhatsApp',
                    ...(contactData.label ? { label: String(contactData.label).trim() } : {}),
                    consentStatus: contactData.consentStatus || 'Consent_Pending',
                    ...(contactData.dateOfBirth ? { dateOfBirth: contactData.dateOfBirth } : {}),
                });
                const created = normalizeApiContact(res?.data);
                set((state) => ({ contacts: [created, ...state.contacts] }));
                return created;
            }
            const localContact = {
                id: `cnt-${Date.now()}`,
                customerId: contactData.customerId || get().selectedAccount?.id || 'cust-001',
                name: contactData.name,
                phone: normalizedPhone,
                email: contactData.email || '',
                companyName: contactData.companyName || '',
                channel: contactData.channel || 'WhatsApp',
                source: 'Manual',
                label: contactData.label || 'New',
                consentStatus: contactData.consentStatus || 'Consent Pending',
                dateOfBirth: contactData.dateOfBirth || null,
                lastContacted: 'Just now',
                customerSince: new Date().toLocaleDateString(),
            };
            set((state) => {
                const next = [localContact, ...state.contacts];
                localStorage.setItem('demo_contacts', JSON.stringify(next));
                return { contacts: next };
            });
            return localContact;
        },

        updateContact: async (contactId, updates) => {
            if (isApiAuthEnabled()) {
                const payload = {
                    ...(updates.name !== undefined ? { name: updates.name } : {}),
                    ...(updates.phone !== undefined ? { phone: normalizePhoneToE164(updates.phone) || updates.phone } : {}),
                    ...(updates.email !== undefined ? { email: updates.email || null } : {}),
                    ...(updates.companyName !== undefined ? { companyName: updates.companyName || null } : {}),
                    ...(updates.label !== undefined ? { label: updates.label || null } : {}),
                    ...(updates.consentStatus !== undefined ? { consentStatus: updates.consentStatus } : {}),
                    ...(updates.dateOfBirth !== undefined ? { dateOfBirth: updates.dateOfBirth || null } : {}),
                };
                const res = await api.patch(`/contacts/${contactId}`, payload);
                const updated = normalizeApiContact(res?.data);
                set((state) => ({
                    contacts: state.contacts.map((c) => (c.id === contactId ? updated : c)),
                }));
                return updated;
            }
            let updatedContact = null;
            set((state) => {
                const next = state.contacts.map((c) => {
                    if (c.id !== contactId) return c;
                    updatedContact = { ...c, ...updates };
                    return updatedContact;
                });
                localStorage.setItem('demo_contacts', JSON.stringify(next));
                return { contacts: next };
            });
            return updatedContact;
        },

        deleteContact: async (contactId) => {
            if (isApiAuthEnabled()) {
                await api.delete(`/contacts/${contactId}`);
                set((state) => ({
                    contacts: state.contacts.filter((c) => c.id !== contactId),
                }));
                return { deleted: true };
            }
            set((state) => {
                const next = state.contacts.filter((c) => c.id !== contactId);
                localStorage.setItem('demo_contacts', JSON.stringify(next));
                return { contacts: next };
            });
            return { deleted: true };
        },

        bulkImportContacts: async (rows, customerId = null) => {
            if (isApiAuthEnabled()) {
                const res = await api.post('/contacts/import', {
                    ...(customerId && customerId !== 'All' ? { customerId } : {}),
                    contacts: rows,
                });
                await get().fetchContacts();
                return res?.data;
            }
            const added = rows.map((r, idx) => ({
                id: `cnt-imp-${Date.now()}-${idx}`,
                customerId: customerId || get().selectedAccount?.id || 'cust-001',
                name: r.name,
                phone: normalizePhoneToE164(r.phone) || r.phone,
                email: r.email || '',
                companyName: r.companyName || '',
                channel: r.channel || 'WhatsApp',
                source: 'CSV Import',
                label: r.label || 'Imported',
                consentStatus: 'Consent Pending',
                lastContacted: 'Imported',
            }));
            set((state) => {
                const next = [...added, ...state.contacts];
                localStorage.setItem('demo_contacts', JSON.stringify(next));
                return { contacts: next };
            });
            return { imported: added.length, updated: 0, skipped: 0, total: rows.length };
        },

        verifyRazorpayRecharge: async ({ razorpayOrderId, razorpayPaymentId, razorpaySignature, amount, currency = 'INR' }) => {
            const res = await api.post('/wallet/razorpay-verify', {
                razorpayOrderId,
                razorpayPaymentId,
                razorpaySignature,
                amount,
                currency,
            });
            await get().fetchWallet();
            return res?.data;
        },

        // Phase 05: CRM Contacts, Leads, Duplicate Handling & Lead Source Integrations (Strictly Tenant-Scoped)
        findDuplicateMatch: ({ email, phone, excludeLeadId = null, customerId = null }) => {
            let match = null;
            set((state) => {
                const targetCustomerId = customerId || (
                    state.selectedAccount?.id && state.selectedAccount.id !== 'platform'
                        ? state.selectedAccount.id
                        : null
                );
                match = detectDuplicateLead(
                    { email, phone, excludeLeadId, customerId: targetCustomerId },
                    state.leads,
                    state.contacts
                );
                return {};
            });
            return match;
        },

        addCrmLead: async (leadData, { forceCreate = false } = {}) => {
            if (isApiAuthEnabled()) {
                const targetCustomerId =
                    leadData.customerId ||
                    (get().selectedAccount?.id && get().selectedAccount.id !== 'platform'
                        ? get().selectedAccount.id
                        : undefined);
                const normalizedPhone = normalizePhoneToE164(leadData.phone) || String(leadData.phone || '').trim();
                const dup = !forceCreate
                    ? detectDuplicateLead(
                          { email: leadData.email, phone: normalizedPhone, customerId: targetCustomerId },
                          get().leads,
                          get().contacts
                      )
                    : null;
                if (dup) {
                    return { ok: false, duplicate: dup };
                }

                try {
                    const res = await api.post('/leads', {
                        ...(targetCustomerId ? { customerId: targetCustomerId } : {}),
                        name: String(leadData.name || 'New Lead').trim(),
                        phone: normalizedPhone,
                        email: leadData.email ? String(leadData.email).trim() : null,
                        companyName: leadData.companyName ? String(leadData.companyName).trim() : null,
                        country: leadData.country || leadData.interested_country || null,
                        interestedCountry: leadData.interested_country || leadData.country || null,
                        source: leadData.source || 'Manual',
                        stage: toApiStage(leadData.stage || 'New'),
                        consentStatus: toApiConsent(leadData.consentStatus || 'Consent Pending'),
                        ...(leadData.assigned_to ? { assignedTo: leadData.assigned_to } : {}),
                        ...(leadData.next_followup_date ? { nextFollowupAt: leadData.next_followup_date } : {}),
                    });
                    const created = normalizeApiLead(res?.data);
                    set((state) => ({
                        leads: [created, ...state.leads],
                        leadsMeta: state.leadsMeta
                            ? { ...state.leadsMeta, total: (state.leadsMeta.total || 0) + 1 }
                            : state.leadsMeta,
                    }));
                    return { ok: true, lead: created };
                } catch (err) {
                    if (err?.status === 409) {
                        const dupId = err?.details?.find?.((d) => d.field === 'existingLeadId')?.message;
                        const existing =
                            (dupId && get().leads.find((l) => String(l.id) === String(dupId))) ||
                            get().leads.find((l) => (l.phoneNormalized || l.phone) === normalizedPhone);
                        return {
                            ok: false,
                            duplicate: existing
                                ? { existingLead: existing, matchedBy: 'Phone' }
                                : { existingLead: { id: dupId, name: err?.details?.find?.((d) => d.field === 'existingLeadName')?.message || 'Existing Lead', phone: normalizedPhone }, matchedBy: 'Phone' },
                            error: err.message,
                        };
                    }
                    return { ok: false, error: err?.message || 'Failed to create lead.' };
                }
            }

            let outcome = { ok: false };
            set((state) => {
                const targetCustomer =
                    state.customers.find((c) => c.id === leadData.customerId) ||
                    (state.selectedAccount?.id && state.selectedAccount.id !== 'platform'
                        ? state.customers.find((c) => c.id === state.selectedAccount.id)
                        : null) ||
                    null;

                if (!targetCustomer) {
                    outcome = { ok: false, error: 'Select a customer workspace before creating a lead.' };
                    return {};
                }

                const targetCustomerId = targetCustomer.id;
                const normalizedPhone = normalizePhoneToE164(leadData.phone);
                const dup = !forceCreate
                    ? detectDuplicateLead(
                          { email: leadData.email, phone: normalizedPhone, customerId: targetCustomerId },
                          state.leads,
                          state.contacts
                      )
                    : null;

                if (dup) {
                    outcome = { ok: false, duplicate: dup };
                    return {};
                }

                const nextId = Math.max(...state.leads.map((l) => Number(l.id) || 0), 100) + 1;
                const assignedUser = (state.users || mockUsers).find((u) => u.id === leadData.assigned_to);
                const nowIso = new Date().toISOString();
                const todayDate = nowIso.split('T')[0];
                const newLead = {
                    id: nextId,
                    customerId: targetCustomerId,
                    companyName: targetCustomer.companyName,
                    name: String(leadData.name || 'New Lead').trim(),
                    phone: normalizedPhone || String(leadData.phone || '').trim(),
                    email: String(leadData.email || '').trim(),
                    country: leadData.country || leadData.interested_country || targetCustomer.country || 'Global',
                    interested_country: leadData.country || leadData.interested_country || targetCustomer.country || 'Global',
                    qualification: leadData.qualification || '-',
                    consentStatus: leadData.consentStatus || 'Opted In',
                    consentDate: leadData.consentDate || todayDate,
                    source: leadData.source || 'WhatsApp',
                    stage: leadData.stage || 'New',
                    assigned_to: assignedUser?.id || leadData.assigned_to || null,
                    assigned_name: assignedUser?.name || leadData.assigned_name || null,
                    last_conversation_date: nowIso,
                    next_followup_date: leadData.next_followup_date || null,
                    created_at: nowIso,
                };

                const nextLeads = [newLead, ...state.leads];
                localStorage.setItem('demo_leads', JSON.stringify(nextLeads));

                // Upsert into tenant-scoped CRM Contacts if missing in THIS workspace
                const hasContact = Boolean(
                    detectDuplicateLead(
                        { email: newLead.email, phone: newLead.phone, customerId: targetCustomerId },
                        [],
                        state.contacts
                    )?.existingContact
                );
                let nextContacts = state.contacts;
                let contactAdded = false;
                if (!hasContact) {
                    const newContact = {
                        id: `cnt-${Date.now().toString().slice(-6)}`,
                        customerId: newLead.customerId,
                        companyName: newLead.companyName,
                        name: newLead.name,
                        phone: newLead.phone,
                        email: newLead.email,
                        assigned_to: newLead.assigned_to || null,
                        consentStatus: newLead.consentStatus,
                        channel: newLead.source === 'Meta Ads' || newLead.source === 'Facebook' ? 'Meta Ads' : newLead.source,
                        source: newLead.source,
                        label: newLead.stage === 'Converted' ? 'VIP Customer' : `${newLead.stage} Lead`,
                        lastContacted: 'Just now',
                        customerSince: new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }),
                        orders: [],
                        activities: [
                            {
                                id: `cact-${Date.now()}`,
                                title: `Lead captured from ${newLead.source}`,
                                time: 'Just now',
                                detail: `Added to ${newLead.companyName} (${newLead.consentStatus})`,
                            },
                        ],
                    };
                    nextContacts = [newContact, ...state.contacts];
                    localStorage.setItem('demo_contacts', JSON.stringify(nextContacts));
                    contactAdded = true;
                }

                // Sync customer dashboard counts & recent activity/leads
                const nextCustomers = state.customers.map((cust) => {
                    if (cust.id !== newLead.customerId) return cust;
                    return {
                        ...cust,
                        leadsCount: (Number(cust.leadsCount) || 0) + 1,
                        contactsCount: (Number(cust.contactsCount) || 0) + (contactAdded ? 1 : 0),
                        conversionsCount: (Number(cust.conversionsCount) || 0) + (newLead.stage === 'Converted' ? 1 : 0),
                        recentLeads: [
                            {
                                id: `lead-${newLead.id}`,
                                name: newLead.name,
                                phone: newLead.phone || newLead.email,
                                stage: newLead.stage,
                                source: newLead.source,
                                updatedAt: 'Just now',
                            },
                            ...(cust.recentLeads || []).slice(0, 4),
                        ],
                        recentActivity: [
                            {
                                id: `act-${Date.now()}`,
                                action: `New ${newLead.source} lead captured: ${newLead.name}`,
                                time: 'Just now',
                                actor: state.user?.name || 'CRM Sync (Demo)',
                            },
                            ...(cust.recentActivity || []).slice(0, 6),
                        ],
                    };
                });
                localStorage.setItem('demo_customers', JSON.stringify(nextCustomers));

                const nextSelected = state.selectedAccount?.id === newLead.customerId
                    ? nextCustomers.find((c) => c.id === newLead.customerId) || state.selectedAccount
                    : state.selectedAccount;
                if (nextSelected && state.selectedAccount?.id === newLead.customerId) {
                    localStorage.setItem('demo_customer_account', JSON.stringify(nextSelected));
                }

                outcome = { ok: true, lead: newLead, contactAdded };
                return {
                    leads: nextLeads,
                    contacts: nextContacts,
                    customers: nextCustomers,
                    selectedAccount: nextSelected,
                };
            });
            return outcome;
        },

        mergeDuplicateLead: async ({ existingLeadId, existingContactId = null, incomingLead }) => {
            if (isApiAuthEnabled() && existingLeadId) {
                const res = await api.patch(`/leads/${existingLeadId}`, {
                    ...(incomingLead.name ? { name: incomingLead.name } : {}),
                    ...(incomingLead.phone ? { phone: normalizePhoneToE164(incomingLead.phone) || incomingLead.phone } : {}),
                    ...(incomingLead.email !== undefined ? { email: incomingLead.email || null } : {}),
                    ...(incomingLead.country ? { country: incomingLead.country } : {}),
                });
                const updated = normalizeApiLead(res?.data);
                set((state) => ({
                    leads: state.leads.map((l) => (String(l.id) === String(existingLeadId) ? updated : l)),
                }));
                return updated;
            }

            let mergedRecord = null;
            set((state) => {
                const nowIso = new Date().toISOString();
                let affectedCustomerId = null;

                const nextLeads = state.leads.map((l) => {
                    if (String(l.id) !== String(existingLeadId)) return l;
                    affectedCustomerId = l.customerId;
                    mergedRecord = {
                        ...l,
                        name: incomingLead.name || l.name,
                        phone: normalizePhoneToE164(incomingLead.phone) || l.phone,
                        email: incomingLead.email || l.email,
                        country: incomingLead.country || l.country,
                        interested_country: incomingLead.country || l.interested_country,
                        qualification: incomingLead.qualification || l.qualification,
                        last_conversation_date: nowIso,
                    };
                    return mergedRecord;
                });
                localStorage.setItem('demo_leads', JSON.stringify(nextLeads));

                const nextContacts = state.contacts.map((c) => {
                    if (affectedCustomerId && c.customerId && c.customerId !== affectedCustomerId) return c;
                    const isMatch = existingContactId
                        ? c.id === existingContactId
                        : mergedRecord && (
                            (mergedRecord.email && String(c.email || '').toLowerCase() === String(mergedRecord.email).toLowerCase()) ||
                            (mergedRecord.phone && String(c.phone || '').replace(/\D/g, '').slice(-9) === String(mergedRecord.phone).replace(/\D/g, '').slice(-9))
                        );
                    if (!isMatch) return c;
                    affectedCustomerId = affectedCustomerId || c.customerId;
                    return {
                        ...c,
                        name: incomingLead.name || c.name,
                        phone: incomingLead.phone || c.phone,
                        email: incomingLead.email || c.email,
                        lastContacted: 'Just now',
                        activities: [
                            {
                                id: `cact-${Date.now()}`,
                                title: `Duplicate merged from ${incomingLead.source || 'Lead Source'}`,
                                time: 'Just now',
                                detail: 'Updated existing CRM profile with incoming submission.',
                            },
                            ...(c.activities || []),
                        ],
                    };
                });
                localStorage.setItem('demo_contacts', JSON.stringify(nextContacts));

                const nextCustomers = state.customers.map((cust) => {
                    if (cust.id !== affectedCustomerId) return cust;
                    return {
                        ...cust,
                        recentActivity: [
                            {
                                id: `act-${Date.now()}`,
                                action: `Duplicate lead merged for ${mergedRecord?.name || incomingLead.name}`,
                                time: 'Just now',
                                actor: state.user?.name || 'Duplicate Reviewer',
                            },
                            ...(cust.recentActivity || []).slice(0, 6),
                        ],
                    };
                });
                localStorage.setItem('demo_customers', JSON.stringify(nextCustomers));

                return {
                    leads: nextLeads,
                    contacts: nextContacts,
                    customers: nextCustomers,
                };
            });
            return mergedRecord;
        },

        updateCrmLead: async (leadId, updates) => {
            if (isApiAuthEnabled()) {
                const res = await api.patch(`/leads/${leadId}`, {
                    ...(updates.name !== undefined ? { name: updates.name } : {}),
                    ...(updates.phone !== undefined ? { phone: updates.phone } : {}),
                    ...(updates.email !== undefined ? { email: updates.email || null } : {}),
                    ...(updates.companyName !== undefined ? { companyName: updates.companyName || null } : {}),
                    ...(updates.country !== undefined ? { country: updates.country } : {}),
                    ...(updates.interested_country !== undefined
                        ? { interestedCountry: updates.interested_country }
                        : {}),
                    ...(updates.source !== undefined ? { source: updates.source } : {}),
                    ...(updates.stage !== undefined ? { stage: toApiStage(updates.stage) } : {}),
                    ...(updates.consentStatus !== undefined
                        ? { consentStatus: toApiConsent(updates.consentStatus) }
                        : {}),
                    ...(updates.next_followup_date !== undefined
                        ? { nextFollowupAt: updates.next_followup_date || null }
                        : {}),
                });
                const updated = normalizeApiLead(res?.data);
                set((state) => ({
                    leads: state.leads.map((l) => (String(l.id) === String(leadId) ? updated : l)),
                }));
                return updated;
            }

            set((state) => {
                let customerDelta = null;
                const nextLeads = state.leads.map((lead) => {
                    if (String(lead.id) !== String(leadId)) return lead;
                    const prevConverted = lead.stage === 'Converted';
                    const nextStage = updates.stage !== undefined ? updates.stage : lead.stage;
                    const nextConverted = nextStage === 'Converted';
                    if (prevConverted !== nextConverted) {
                        customerDelta = {
                            customerId: lead.customerId,
                            delta: nextConverted ? 1 : -1,
                            leadName: updates.name || lead.name,
                            nextStage,
                        };
                    }
                    const nextCustomer = updates.customerId
                        ? state.customers.find((c) => c.id === updates.customerId)
                        : null;
                    return {
                        ...lead,
                        ...updates,
                        phone: updates.phone !== undefined ? (normalizePhoneToE164(updates.phone) || updates.phone) : lead.phone,
                        interested_country: updates.country ?? lead.interested_country,
                        companyName: nextCustomer ? nextCustomer.companyName : lead.companyName,
                    };
                });
                localStorage.setItem('demo_leads', JSON.stringify(nextLeads));

                let nextCustomers = state.customers;
                let nextSelected = state.selectedAccount;
                if (customerDelta) {
                    nextCustomers = state.customers.map((cust) => {
                        if (cust.id !== customerDelta.customerId) return cust;
                        return {
                            ...cust,
                            conversionsCount: Math.max(0, (Number(cust.conversionsCount) || 0) + customerDelta.delta),
                            recentActivity: [
                                {
                                    id: `act-${Date.now()}`,
                                    action: `${customerDelta.leadName} stage changed to ${customerDelta.nextStage}`,
                                    time: 'Just now',
                                    actor: state.user?.name || 'CRM Operator',
                                },
                                ...(cust.recentActivity || []).slice(0, 6),
                            ],
                        };
                    });
                    localStorage.setItem('demo_customers', JSON.stringify(nextCustomers));
                    if (state.selectedAccount?.id === customerDelta.customerId) {
                        nextSelected = nextCustomers.find((c) => c.id === customerDelta.customerId) || state.selectedAccount;
                        localStorage.setItem('demo_customer_account', JSON.stringify(nextSelected));
                    }
                }

                return {
                    leads: nextLeads,
                    customers: nextCustomers,
                    selectedAccount: nextSelected,
                };
            });
        },

        claimCrmLead: async (leadId) => {
            if (isApiAuthEnabled()) {
                const res = await api.post(`/leads/${leadId}/claim`, {});
                const updated = normalizeApiLead(res?.data);
                const me = get().user;
                set((state) => ({
                    leads: state.leads.map((l) =>
                        String(l.id) === String(leadId)
                            ? { ...updated, assigned_name: me?.name || updated.assigned_name }
                            : l
                    ),
                }));
                return updated;
            }
            const me = get().user;
            if (me?.id) {
                return get().assignCrmLead(leadId, me.id);
            }
            return null;
        },

        deleteCrmLead: async (leadId) => {
            if (isApiAuthEnabled()) {
                await api.delete(`/leads/${leadId}`);
                set((state) => ({
                    leads: state.leads.filter((l) => String(l.id) !== String(leadId)),
                    leadsMeta: state.leadsMeta
                        ? { ...state.leadsMeta, total: Math.max(0, (state.leadsMeta.total || 1) - 1) }
                        : state.leadsMeta,
                }));
                return { deleted: true };
            }
            set((state) => {
                const nextLeads = state.leads.filter((l) => String(l.id) !== String(leadId));
                localStorage.setItem('demo_leads', JSON.stringify(nextLeads));
                return { leads: nextLeads };
            });
            return { deleted: true };
        },

        addLeadNote: async (leadId, content) => {
            if (isApiAuthEnabled()) {
                const res = await api.post(`/leads/${leadId}/notes`, { content });
                return res?.data;
            }
            return get().updateCrmLead(leadId, { internal_notes: content });
        },

        assignCrmLead: async (leadId, assigneeId) => {
            if (isApiAuthEnabled()) {
                const res = await api.patch(`/leads/${leadId}/assign`, {
                    assignedTo: assigneeId || null,
                });
                const updated = normalizeApiLead(res?.data);
                const assignedUser = get().users.find((u) => u.id === assigneeId);
                set((state) => ({
                    leads: state.leads.map((l) =>
                        String(l.id) === String(leadId)
                            ? { ...updated, assigned_name: assignedUser?.name || updated.assigned_name }
                            : l
                    ),
                }));
                return updated;
            }

            set((state) => {
                const targetLead = state.leads.find((l) => String(l.id) === String(leadId));
                if (!targetLead) return {};
                const assignedUser = (state.users || mockUsers).find((u) => u.id === assigneeId);
                // Prevent cross-tenant agent assignment
                if (assignedUser && assignedUser.customerId && assignedUser.customerId !== 'platform' && targetLead.customerId && assignedUser.customerId !== targetLead.customerId) {
                    return {};
                }
                const nextLeads = state.leads.map((lead) =>
                    String(lead.id) === String(leadId)
                        ? {
                              ...lead,
                              assigned_to: assigneeId || null,
                              assigned_name: assignedUser ? assignedUser.name : null,
                          }
                        : lead
                );
                localStorage.setItem('demo_leads', JSON.stringify(nextLeads));

                const nextContacts = state.contacts.map((c) =>
                    c.customerId === targetLead.customerId &&
                    ((targetLead.email && String(c.email || '').toLowerCase() === String(targetLead.email).toLowerCase()) ||
                     (targetLead.phone && String(c.phone || '').replace(/\D/g, '').slice(-9) === String(targetLead.phone).replace(/\D/g, '').slice(-9)))
                        ? { ...c, assigned_to: assigneeId || null }
                        : c
                );
                localStorage.setItem('demo_contacts', JSON.stringify(nextContacts));

                return { leads: nextLeads, contacts: nextContacts };
            });
        },

        updateLeadConsent: ({ leadId = null, contactId = null, phone = '', customerId = null, consentStatus = 'Opted Out', source = 'WhatsApp STOP' }) => {
            set((state) => {
                const todayDate = new Date().toISOString().split('T')[0];
                const tail = String(phone || '').replace(/\D/g, '').slice(-9);
                const matchesRecord = (rec) => {
                    if (customerId && rec.customerId && rec.customerId !== customerId) return false;
                    if (leadId != null && String(rec.id) === String(leadId)) return true;
                    if (contactId != null && String(rec.id) === String(contactId)) return true;
                    if (tail.length >= 7 && String(rec.phone || '').replace(/\D/g, '').slice(-9) === tail) return true;
                    return false;
                };

                const nextLeads = state.leads.map((l) =>
                    matchesRecord(l)
                        ? { ...l, consentStatus, consentDate: todayDate }
                        : l
                );
                const nextContacts = state.contacts.map((c) =>
                    matchesRecord(c)
                        ? {
                              ...c,
                              consentStatus,
                              consentDate: todayDate,
                              activities: [
                                  {
                                      id: `cact-${Date.now()}`,
                                      title: `Consent updated: ${consentStatus}`,
                                      time: 'Just now',
                                      detail: `Source: ${source}`,
                                  },
                                  ...(c.activities || []).slice(0, 8),
                              ],
                          }
                        : c
                );

                localStorage.setItem('demo_leads', JSON.stringify(nextLeads));
                localStorage.setItem('demo_contacts', JSON.stringify(nextContacts));
                return { leads: nextLeads, contacts: nextContacts };
            });
        },

        bulkImportLeads: async (rows = [], { customerId, source = 'CSV Import', duplicateStrategy = 'skip' } = {}) => {
            if (isApiAuthEnabled()) {
                const sanitized = rows
                    .map((raw) => ({
                        name: String(raw.name || '').trim(),
                        phone: normalizePhoneToE164(raw.phone) || String(raw.phone || '').trim(),
                        ...(raw.email && String(raw.email).trim() ? { email: String(raw.email).trim() } : {}),
                        ...(raw.companyName && String(raw.companyName).trim() ? { companyName: String(raw.companyName).trim() } : {}),
                        ...(raw.country && String(raw.country).trim() ? { country: String(raw.country).trim() } : {}),
                        ...(raw.source ? { source: String(raw.source).trim() } : {}),
                        ...(raw.consentStatus ? { consentStatus: toApiConsent(raw.consentStatus) } : {}),
                    }))
                    .filter((r) => r.name && r.phone && r.phone.length >= 6);

                const res = await api.post('/leads/import', {
                    source,
                    duplicateStrategy,
                    leads: sanitized,
                });
                await get().fetchLeads();
                return res?.data;
            }
            let summary = { imported: 0, skippedDuplicates: 0, errors: 0 };
            set((state) => {
                const targetCustomer =
                    state.customers.find((c) => c.id === customerId) ||
                    (state.selectedAccount?.id && state.selectedAccount.id !== 'platform'
                        ? state.customers.find((c) => c.id === state.selectedAccount.id)
                        : null);
                if (!targetCustomer) return {};

                let nextLeads = [...state.leads];
                let nextContacts = [...state.contacts];
                let maxId = Math.max(...nextLeads.map((l) => Number(l.id) || 0), 100);
                const nowIso = new Date().toISOString();
                const today = nowIso.split('T')[0];

                rows.forEach((raw) => {
                    const name = String(raw.name || '').trim();
                    const phone = normalizePhoneToE164(raw.phone);
                    const email = String(raw.email || '').trim();
                    if (!name || (!phone && !email)) {
                        summary.errors += 1;
                        return;
                    }
                    const dup = detectDuplicateLead(
                        { email, phone, customerId: targetCustomer.id },
                        nextLeads,
                        nextContacts
                    );
                    if (dup) {
                        summary.skippedDuplicates += 1;
                        return;
                    }
                    maxId += 1;
                    const createdLead = {
                        id: maxId,
                        customerId: targetCustomer.id,
                        companyName: targetCustomer.companyName,
                        name,
                        phone,
                        email,
                        country: raw.country || targetCustomer.country || 'Global',
                        interested_country: raw.country || targetCustomer.country || 'Global',
                        qualification: raw.qualification || '-',
                        consentStatus: raw.consentStatus || 'Opted In',
                        consentDate: today,
                        source: raw.source || source,
                        stage: raw.stage || 'New',
                        assigned_to: raw.assigned_to || null,
                        assigned_name: raw.assigned_name || null,
                        last_conversation_date: nowIso,
                        next_followup_date: null,
                        created_at: nowIso,
                    };
                    nextLeads = [createdLead, ...nextLeads];
                    nextContacts = [
                        {
                            id: `cnt-${maxId}-${Date.now().toString().slice(-3)}`,
                            customerId: targetCustomer.id,
                            companyName: targetCustomer.companyName,
                            name,
                            phone,
                            email,
                            assigned_to: createdLead.assigned_to,
                            consentStatus: createdLead.consentStatus,
                            channel: createdLead.source,
                            source: createdLead.source,
                            label: 'Imported Lead',
                            lastContacted: 'Just now',
                            customerSince: today,
                            orders: [],
                            activities: [{ id: `cact-${Date.now()}-${maxId}`, title: `Imported from ${source}`, time: 'Just now', detail: `Added via bulk CSV (${createdLead.consentStatus})` }],
                        },
                        ...nextContacts,
                    ];
                    summary.imported += 1;
                });

                localStorage.setItem('demo_leads', JSON.stringify(nextLeads));
                localStorage.setItem('demo_contacts', JSON.stringify(nextContacts));
                return { leads: nextLeads, contacts: nextContacts };
            });
            return summary;
        },

        fetchLeadSources: async (customerId = null) => {
            if (!isApiAuthEnabled()) return [];
            const query = customerId && customerId !== 'All' && customerId !== 'platform'
                ? `?customerId=${encodeURIComponent(customerId)}`
                : '';
            const res = await apiRequest(`/lead-sources${query}`);
            const { items, hydratedAutomationConfig } = normalizeLeadSourcesAndHandoff(
                Array.isArray(res?.data) ? res.data : [],
                mockLeadSources,
                mockLeadAutomationConfig
            );
            const resolvedTenant = customerId || get().selectedAccount?.id || get().user?.customerId || 'default';
            set((state) => ({
                leadSources: items,
                leadSourcesByCustomer: {
                    ...state.leadSourcesByCustomer,
                    [resolvedTenant]: items,
                },
                leadAutomationConfig: hydratedAutomationConfig,
            }));
            return items;
        },

        updateLeadSource: async (sourceId, updates, customerId = null) => {
            if (isApiAuthEnabled()) {
                const resolvedTenant = customerId || get().selectedAccount?.id || get().user?.customerId;
                const query = resolvedTenant && resolvedTenant !== 'All' && resolvedTenant !== 'platform'
                    ? `?customerId=${encodeURIComponent(resolvedTenant)}`
                    : '';
                const rawCreds = {
                    ...(updates.config && typeof updates.config === 'object' ? updates.config : {}),
                    ...(updates.credentials && typeof updates.credentials === 'object' ? updates.credentials : {}),
                };
                const filteredCreds = Object.fromEntries(
                    Object.entries(rawCreds).filter(([, v]) => v !== undefined && v !== null && String(v).trim() !== '')
                );
                const hasCredPayload = Object.keys(filteredCreds).length > 0;
                const existingSource = (get().leadSourcesByCustomer?.[resolvedTenant] || get().leadSources || [])
                    .find((s) => s.id === sourceId || s.sourceKey === sourceId);
                const mergedMetadata = updates.metadata !== undefined
                    ? {
                        ...(existingSource?.metadata && typeof existingSource.metadata === 'object' ? existingSource.metadata : {}),
                        ...updates.metadata,
                    }
                    : undefined;

                const res = await apiRequest(`/lead-sources/${encodeURIComponent(sourceId)}${query}`, {
                    method: 'PUT',
                    body: {
                        ...(updates.name !== undefined ? { name: updates.name } : {}),
                        ...(updates.connected !== undefined ? { connected: updates.connected } : {}),
                        ...(updates.enabled !== undefined ? { enabled: updates.enabled } : {}),
                        ...(hasCredPayload ? { credentials: filteredCreds } : {}),
                        ...(updates.fieldMapping !== undefined ? { fieldMapping: updates.fieldMapping } : {}),
                        ...(mergedMetadata !== undefined ? { metadata: mergedMetadata } : {}),
                    },
                });
                const updated = res?.data;
                if (updated) {
                    const normalized = {
                        ...updated,
                        id: updated.sourceKey || updated.id,
                        config: {},
                        hasCredentials: Boolean(updated.hasCredentials || hasCredPayload),
                        lastSync: updated.lastSyncAt ? new Date(updated.lastSyncAt).toLocaleString() : 'Never',
                        metadata: updated.metadata ?? mergedMetadata ?? existingSource?.metadata ?? null,
                    };
                    set((state) => {
                        const prev = state.leadSourcesByCustomer[resolvedTenant] || state.leadSources || [];
                        const exists = prev.some((s) => s.id === normalized.id);
                        const nextList = exists
                            ? prev.map((s) => (s.id === normalized.id ? { ...s, ...normalized } : s))
                            : [...prev, normalized];
                        return {
                            leadSources: nextList,
                            leadSourcesByCustomer: {
                                ...state.leadSourcesByCustomer,
                                [resolvedTenant]: nextList,
                            },
                        };
                    });
                }
                return updated;
            }
            set((state) => {
                const resolvedTenant = customerId || (
                    state.selectedAccount?.id && state.selectedAccount.id !== 'platform'
                        ? state.selectedAccount.id
                        : 'cust-001'
                );
                const currentTenantSources = state.leadSourcesByCustomer[resolvedTenant] || state.buildDefaultSourcesForTenant(resolvedTenant);
                const nextTenantSources = currentTenantSources.map((src) => {
                    if (src.id !== sourceId) return src;
                    return {
                        ...src,
                        ...updates,
                        config: updates.config ? { ...src.config, ...updates.config } : src.config,
                        ...(updates.metadata !== undefined
                            ? {
                                metadata: {
                                    ...(src.metadata && typeof src.metadata === 'object' ? src.metadata : {}),
                                    ...updates.metadata,
                                },
                            }
                            : {}),
                        fieldMapping: updates.fieldMapping ? { ...src.fieldMapping, ...updates.fieldMapping } : src.fieldMapping,
                    };
                });
                const nextByCustomer = { ...state.leadSourcesByCustomer, [resolvedTenant]: nextTenantSources };
                localStorage.setItem('demo_lead_sources_by_customer', JSON.stringify(nextByCustomer));
                const nextFlat = resolvedTenant === 'cust-001' ? nextTenantSources : state.leadSources;
                localStorage.setItem('demo_lead_sources', JSON.stringify(nextFlat));
                return { leadSourcesByCustomer: nextByCustomer, leadSources: nextFlat };
            });
        },

        testLeadSourceConnection: async (sourceId, customerId = null) => {
            if (isApiAuthEnabled()) {
                const resolvedTenant = customerId || get().selectedAccount?.id || get().user?.customerId;
                const query = resolvedTenant && resolvedTenant !== 'All' && resolvedTenant !== 'platform'
                    ? `?customerId=${encodeURIComponent(resolvedTenant)}`
                    : '';
                const res = await apiRequest(`/lead-sources/${encodeURIComponent(sourceId)}/test${query}`, {
                    method: 'POST',
                    body: {},
                });
                await get().fetchLeadSources(resolvedTenant);
                return res?.data;
            }
            let updatedSource = null;
            set((state) => {
                const resolvedTenant = customerId || (
                    state.selectedAccount?.id && state.selectedAccount.id !== 'platform'
                        ? state.selectedAccount.id
                        : 'cust-001'
                );
                const nowStr = `${new Date().toISOString().split('T')[0]} ${new Date().toTimeString().slice(0, 5)}`;
                const currentTenantSources = state.leadSourcesByCustomer[resolvedTenant] || state.buildDefaultSourcesForTenant(resolvedTenant);
                const nextTenantSources = currentTenantSources.map((src) => {
                    if (src.id !== sourceId) return src;
                    updatedSource = {
                        ...src,
                        connected: true,
                        lastSync: nowStr,
                        lastTestStatus: 'Connection verified (Demo 200 OK)',
                    };
                    return updatedSource;
                });
                const nextByCustomer = { ...state.leadSourcesByCustomer, [resolvedTenant]: nextTenantSources };
                localStorage.setItem('demo_lead_sources_by_customer', JSON.stringify(nextByCustomer));
                const nextFlat = resolvedTenant === 'cust-001' ? nextTenantSources : state.leadSources;
                localStorage.setItem('demo_lead_sources', JSON.stringify(nextFlat));
                return { leadSourcesByCustomer: nextByCustomer, leadSources: nextFlat };
            });
            return updatedSource;
        },

        discoverMetaPages: async (payload, customerId = null) => {
            if (!isApiAuthEnabled()) {
                return { userAccessToken: 'demo', pages: [] };
            }
            const resolvedTenant = customerId || get().selectedAccount?.id || get().user?.customerId;
            const query = resolvedTenant && resolvedTenant !== 'All' && resolvedTenant !== 'platform'
                ? `?customerId=${encodeURIComponent(resolvedTenant)}`
                : '';
            const res = await apiRequest(`/lead-sources/meta_ads/oauth-pages${query}`, {
                method: 'POST',
                body: payload,
            });
            return res?.data || { userAccessToken: '', pages: [] };
        },

        connectMetaPage: async (payload, customerId = null) => {
            if (!isApiAuthEnabled()) return null;
            const resolvedTenant = customerId || get().selectedAccount?.id || get().user?.customerId;
            const query = resolvedTenant && resolvedTenant !== 'All' && resolvedTenant !== 'platform'
                ? `?customerId=${encodeURIComponent(resolvedTenant)}`
                : '';
            const res = await apiRequest(`/lead-sources/meta_ads/connect-page${query}`, {
                method: 'POST',
                body: payload,
            });
            const updatedSource = res?.data;
            if (updatedSource) {
                await get().fetchLeadSources(resolvedTenant).catch(() => {});
            }
            return updatedSource;
        },

        toggleLeadSource: async (sourceId, customerId = null) => {
            if (isApiAuthEnabled()) {
                const state = get();
                const resolvedTenant = customerId || state.selectedAccount?.id || state.user?.customerId;
                const currentList = state.leadSourcesByCustomer[resolvedTenant] || state.leadSources || [];
                const target = currentList.find((s) => s.id === sourceId || s.sourceKey === sourceId);
                return await get().updateLeadSource(sourceId, { enabled: !(target?.enabled) }, resolvedTenant);
            }
            set((state) => {
                const resolvedTenant = customerId || (
                    state.selectedAccount?.id && state.selectedAccount.id !== 'platform'
                        ? state.selectedAccount.id
                        : 'cust-001'
                );
                const currentTenantSources = state.leadSourcesByCustomer[resolvedTenant] || state.buildDefaultSourcesForTenant(resolvedTenant);
                const nextTenantSources = currentTenantSources.map((src) =>
                    src.id === sourceId ? { ...src, enabled: !src.enabled } : src
                );
                const nextByCustomer = { ...state.leadSourcesByCustomer, [resolvedTenant]: nextTenantSources };
                localStorage.setItem('demo_lead_sources_by_customer', JSON.stringify(nextByCustomer));
                const nextFlat = resolvedTenant === 'cust-001' ? nextTenantSources : state.leadSources;
                localStorage.setItem('demo_lead_sources', JSON.stringify(nextFlat));
                return { leadSourcesByCustomer: nextByCustomer, leadSources: nextFlat };
            });
        },

        recordLeadSourceSync: (sourceId, customerId = null) => {
            set((state) => {
                const resolvedTenant = customerId || (
                    state.selectedAccount?.id && state.selectedAccount.id !== 'platform'
                        ? state.selectedAccount.id
                        : 'cust-001'
                );
                const nowStr = `${new Date().toISOString().split('T')[0]} ${new Date().toTimeString().slice(0, 5)}`;
                const currentTenantSources = state.leadSourcesByCustomer[resolvedTenant] || state.buildDefaultSourcesForTenant(resolvedTenant);
                const nextTenantSources = currentTenantSources.map((src) =>
                    src.id === sourceId
                        ? {
                              ...src,
                              connected: true,
                              receivedCount: (Number(src.receivedCount) || 0) + 1,
                              lastSync: nowStr,
                          }
                        : src
                );
                const nextByCustomer = { ...state.leadSourcesByCustomer, [resolvedTenant]: nextTenantSources };
                localStorage.setItem('demo_lead_sources_by_customer', JSON.stringify(nextByCustomer));
                const nextFlat = resolvedTenant === 'cust-001' ? nextTenantSources : state.leadSources;
                localStorage.setItem('demo_lead_sources', JSON.stringify(nextFlat));
                return { leadSourcesByCustomer: nextByCustomer, leadSources: nextFlat };
            });
        },

        fetchUsers: async () => {
            if (!isApiAuthEnabled()) return get().users;
            const res = await api.get('/users?limit=100');
            const normalized = Array.isArray(res?.data) ? res.data.map(normalizeApiUser) : [];
            set({ users: normalized });
            return normalized;
        },

        // Persisted Team Users CRUD (Users.jsx)
        addUser: async (userData) => {
            if (isApiAuthEnabled()) {
                const res = await api.post('/users', {
                    name: String(userData.name || '').trim(),
                    email: String(userData.email || '').trim().toLowerCase(),
                    password: userData.password,
                    role: userData.role || 'AGENT',
                    ...(userData.customerId && userData.customerId !== 'platform'
                        ? { customerId: userData.customerId }
                        : {}),
                    country: userData.country || 'Global',
                });
                const created = normalizeApiUser(res?.data);
                set((state) => ({ users: [created, ...state.users] }));
                return created;
            }

            let created = null;
            set((state) => {
                const nextId = `usr-${Date.now().toString().slice(-4)}`;
                created = {
                    id: nextId,
                    customerId: userData.customerId || (state.selectedAccount?.id && state.selectedAccount.id !== 'platform' ? state.selectedAccount.id : 'cust-001'),
                    name: String(userData.name || '').trim(),
                    email: String(userData.email || '').trim().toLowerCase(),
                    role: userData.role === 'SUPER_ADMIN' && normalizeRoleKey(state.role) !== 'SUPER_ADMIN' ? 'ADMIN' : (userData.role || 'AGENT'),
                    status: userData.status || 'Active',
                    country: userData.country || 'USA',
                };
                const nextUsers = [created, ...state.users];
                localStorage.setItem('demo_users', JSON.stringify(nextUsers));
                return { users: nextUsers };
            });
            return created;
        },

        updateUserRecord: async (userId, updates) => {
            if (isApiAuthEnabled()) {
                const res = await api.patch(`/users/${userId}`, {
                    ...(updates.name !== undefined ? { name: updates.name } : {}),
                    ...(updates.role !== undefined ? { role: updates.role } : {}),
                    ...(updates.country !== undefined ? { country: updates.country } : {}),
                });
                const updated = normalizeApiUser(res?.data);
                set((state) => ({
                    users: state.users.map((u) => (u.id === userId ? updated : u)),
                }));
                return updated;
            }

            set((state) => {
                const nextUsers = state.users.map((u) => (u.id === userId ? { ...u, ...updates } : u));
                localStorage.setItem('demo_users', JSON.stringify(nextUsers));
                return { users: nextUsers };
            });
        },

        toggleUserStatus: async (userId) => {
            if (isApiAuthEnabled()) {
                const existing = get().users.find((u) => u.id === userId);
                const nextStatus = existing?.status === 'Active' ? 'Inactive' : 'Active';
                const res = await api.patch(`/users/${userId}/status`, { status: nextStatus });
                const updated = normalizeApiUser(res?.data);
                set((state) => ({
                    users: state.users.map((u) => (u.id === userId ? updated : u)),
                }));
                return updated;
            }

            set((state) => {
                const nextUsers = state.users.map((u) =>
                    u.id === userId ? { ...u, status: u.status === 'Active' ? 'Inactive' : 'Active' } : u
                );
                localStorage.setItem('demo_users', JSON.stringify(nextUsers));
                return { users: nextUsers };
            });
        },

        // Persisted Notifications CRUD
        addNotification: (notif) => {
            set((state) => {
                const created = {
                    id: `notif-${Date.now()}`,
                    customerId: notif.customerId || 'platform',
                    targetRole: notif.targetRole || 'ALL',
                    userId: notif.userId || null,
                    type: notif.type || 'Info',
                    title: notif.title || 'Workspace Update',
                    message: notif.message || '',
                    time: 'Just now',
                    read: false,
                    route: notif.route || '/dashboard',
                };
                const nextNotifs = [created, ...state.notifications].slice(0, 60);
                localStorage.setItem('demo_notifications', JSON.stringify(nextNotifs));
                return { notifications: nextNotifs };
            });
        },

        fetchNotifications: async () => {
            if (!isApiAuthEnabled()) return get().notifications;
            const res = await api.get('/notifications?limit=50');
            const rawItems = Array.isArray(res?.data?.items) ? res.data.items : [];
            const normalized = rawItems.map((n) => ({
                ...n,
                read: Boolean(n.isRead ?? n.read),
                time: n.createdAt ? new Date(n.createdAt).toLocaleString() : 'Just now',
            }));
            set({ notifications: normalized });
            return normalized;
        },

        markNotificationRead: async (notifId) => {
            if (isApiAuthEnabled()) {
                await api.patch(`/notifications/${notifId}/read`);
                set((state) => ({
                    notifications: state.notifications.map((n) =>
                        n.id === notifId ? { ...n, read: true, isRead: true } : n
                    ),
                }));
                return;
            }

            set((state) => {
                const nextNotifs = state.notifications.map((n) => (n.id === notifId ? { ...n, read: true } : n));
                localStorage.setItem('demo_notifications', JSON.stringify(nextNotifs));
                return { notifications: nextNotifs };
            });
        },

        markAllNotificationsRead: async (customerId = null) => {
            if (isApiAuthEnabled()) {
                await api.post('/notifications/read-all');
                set((state) => ({
                    notifications: state.notifications.map((n) => ({ ...n, read: true, isRead: true })),
                }));
                return;
            }

            set((state) => {
                const nextNotifs = state.notifications.map((n) =>
                    !customerId || n.customerId === customerId || n.customerId === 'platform'
                        ? { ...n, read: true }
                        : n
                );
                localStorage.setItem('demo_notifications', JSON.stringify(nextNotifs));
                return { notifications: nextNotifs };
            });
        },

        // Persisted Meta & Google Ads per tenant (F4)
        fetchMetaAds: async (customerId = null) => {
            if (!isApiAuthEnabled()) return null;
            const resolvedTenant = customerId || get().selectedAccount?.id || get().user?.customerId;
            const query = resolvedTenant && resolvedTenant !== 'All' && resolvedTenant !== 'platform'
                ? `?customerId=${encodeURIComponent(resolvedTenant)}`
                : '';
            const res = await apiRequest(`/meta-ads${query}`);
            const data = res?.data;
            if (data && resolvedTenant) {
                set((state) => ({
                    metaAdsByCustomer: {
                        ...state.metaAdsByCustomer,
                        [resolvedTenant]: data,
                    },
                }));
            }
            return data;
        },

        updateMetaAdsWorkspace: async (customerId, updater) => {
            if (isApiAuthEnabled()) {
                const current = get().metaAdsByCustomer[customerId] || {
                    connected: false,
                    adAccountId: '',
                    pageName: '',
                    dailySpendCap: 100,
                };
                const nextWorkspace = typeof updater === 'function' ? updater(current) : { ...current, ...updater };
                const query = customerId && customerId !== 'All' && customerId !== 'platform'
                    ? `?customerId=${encodeURIComponent(customerId)}`
                    : '';
                const res = await apiRequest(`/meta-ads${query}`, {
                    method: 'PUT',
                    body: {
                        ...(nextWorkspace.connected !== undefined ? { connected: Boolean(nextWorkspace.connected) } : {}),
                        ...(nextWorkspace.adAccountId !== undefined ? { adAccountId: nextWorkspace.adAccountId || null } : {}),
                        ...(nextWorkspace.pageName !== undefined ? { pageName: nextWorkspace.pageName || null } : {}),
                        ...(nextWorkspace.dailySpendCap !== undefined ? { dailySpendCap: Number(nextWorkspace.dailySpendCap) } : {}),
                        ...(nextWorkspace.conversionFeedback !== undefined ? { conversionFeedback: Boolean(nextWorkspace.conversionFeedback) } : {}),
                    },
                });
                const saved = res?.data || nextWorkspace;
                set((state) => ({
                    metaAdsByCustomer: {
                        ...state.metaAdsByCustomer,
                        [customerId]: { ...nextWorkspace, ...saved },
                    },
                }));
                return saved;
            }
            set((state) => {
                const current = state.metaAdsByCustomer[customerId] || {
                    connected: false,
                    adAccountId: '',
                    pageName: '',
                    dailySpendCap: 100,
                    billingConfirmation: 'Direct Meta Ad Manager Billing (Platform zero-commission)',
                    leadForms: [],
                    campaigns: [],
                };
                const nextWorkspace = typeof updater === 'function' ? updater(current) : { ...current, ...updater };
                const nextMap = { ...state.metaAdsByCustomer, [customerId]: nextWorkspace };
                localStorage.setItem('demo_meta_ads_by_customer', JSON.stringify(nextMap));
                return { metaAdsByCustomer: nextMap };
            });
        },

        syncGoogleSheetsNow: async (customerId = null) => {
            if (!isApiAuthEnabled()) return { syncedRows: 0, importedLeads: 0 };
            const resolvedTenant = customerId || get().selectedAccount?.id || get().user?.customerId;
            const query = resolvedTenant && resolvedTenant !== 'All' && resolvedTenant !== 'platform'
                ? `?customerId=${encodeURIComponent(resolvedTenant)}`
                : '';
            const res = await apiRequest(`/lead-sources/google-sheets/sync${query}`, { method: 'POST' });
            await get().fetchLeadSources(resolvedTenant).catch(() => {});
            return res?.data || { syncedRows: 0, importedLeads: 0 };
        },

        getGoogleSheetsOAuthUrl: async (customerId = null) => {
            if (!isApiAuthEnabled()) return null;
            const resolvedTenant = customerId || get().selectedAccount?.id || get().user?.customerId;
            const query = resolvedTenant && resolvedTenant !== 'All' && resolvedTenant !== 'platform'
                ? `?customerId=${encodeURIComponent(resolvedTenant)}`
                : '';
            const res = await apiRequest(`/lead-sources/google-sheets/oauth/url${query}`);
            return res?.data?.url || null;
        },

        fetchGoogleSpreadsheets: async (customerId = null) => {
            if (!isApiAuthEnabled()) return [];
            const resolvedTenant = customerId || get().selectedAccount?.id || get().user?.customerId;
            const query = resolvedTenant && resolvedTenant !== 'All' && resolvedTenant !== 'platform'
                ? `?customerId=${encodeURIComponent(resolvedTenant)}`
                : '';
            const res = await apiRequest(`/lead-sources/google-sheets/spreadsheets${query}`);
            return Array.isArray(res?.data) ? res.data : [];
        },

        fetchGoogleSpreadsheetTabs: async (spreadsheetId, tab = '', customerId = null) => {
            if (!isApiAuthEnabled() || !spreadsheetId) return { tabs: [], headers: [] };
            const resolvedTenant = customerId || get().selectedAccount?.id || get().user?.customerId;
            const params = new URLSearchParams();
            if (tab) params.set('tab', tab);
            if (resolvedTenant && resolvedTenant !== 'All' && resolvedTenant !== 'platform') {
                params.set('customerId', resolvedTenant);
            }
            const qs = params.toString() ? `?${params.toString()}` : '';
            const res = await apiRequest(
                `/lead-sources/google-sheets/spreadsheets/${encodeURIComponent(spreadsheetId)}/tabs${qs}`
            );
            return res?.data || { tabs: [], headers: [] };
        },

        fetchGoogleAdsWebhookConfig: async (customerId = null) => {
            const resolvedTenant = customerId || get().selectedAccount?.id || get().user?.customerId;
            if (!isApiAuthEnabled()) {
                return {
                    customerId: resolvedTenant || 'cust-001',
                    sourceKey: 'google_ads',
                    webhookUrl: `${window.location.origin}/api/v1/ingest/google-ads/${encodeURIComponent(resolvedTenant || 'cust-001')}`,
                    googleKey: 'gads_demo_key_9f8e7d6c5b4a',
                    generated: false,
                };
            }
            const query = resolvedTenant && resolvedTenant !== 'All' && resolvedTenant !== 'platform'
                ? `?customerId=${encodeURIComponent(resolvedTenant)}`
                : '';
            const res = await apiRequest(`/lead-sources/google-ads/webhook-config${query}`);
            if (res?.data?.generated) {
                await get().fetchLeadSources(resolvedTenant);
            }
            return res?.data || null;
        },

        regenerateGoogleAdsWebhookKey: async (customerId = null) => {
            const resolvedTenant = customerId || get().selectedAccount?.id || get().user?.customerId;
            if (!isApiAuthEnabled()) {
                return {
                    customerId: resolvedTenant || 'cust-001',
                    sourceKey: 'google_ads',
                    webhookUrl: `${window.location.origin}/api/v1/ingest/google-ads/${encodeURIComponent(resolvedTenant || 'cust-001')}`,
                    googleKey: `gads_demo_${Date.now().toString(36)}`,
                    regenerated: true,
                };
            }
            const query = resolvedTenant && resolvedTenant !== 'All' && resolvedTenant !== 'platform'
                ? `?customerId=${encodeURIComponent(resolvedTenant)}`
                : '';
            const res = await apiRequest(`/lead-sources/google-ads/regenerate-key${query}`, {
                method: 'POST',
                body: {},
            });
            await get().fetchLeadSources(resolvedTenant);
            return res?.data || null;
        },

        updateLeadAutomationConfig: async (updates, customerId = null) => {
            let nextConfig;
            set((state) => {
                nextConfig = { ...state.leadAutomationConfig, ...updates };
                localStorage.setItem('demo_lead_automation', JSON.stringify(nextConfig));
                return { leadAutomationConfig: nextConfig };
            });
            if (isApiAuthEnabled()) {
                const resolvedTenant = customerId || get().selectedAccount?.id || get().user?.customerId;
                const query = resolvedTenant && resolvedTenant !== 'All' && resolvedTenant !== 'platform'
                    ? `?customerId=${encodeURIComponent(resolvedTenant)}`
                    : '';
                await apiRequest(`/lead-sources/automation_handoff${query}`, {
                    method: 'PUT',
                    body: {
                        name: 'Lead Automation Handoff',
                        enabled: Boolean(nextConfig?.enabled),
                        connected: true,
                        metadata: nextConfig,
                    },
                }).catch(() => {});
            }
        },

        // Phase 06: External Software Integrations
        fetchExternalIntegrations: async (customerId = null) => {
            if (!isApiAuthEnabled()) return [];
            const resolvedTenant = customerId || get().selectedAccount?.id || get().user?.customerId;
            const query = resolvedTenant && resolvedTenant !== 'All' && resolvedTenant !== 'platform'
                ? `?customerId=${encodeURIComponent(resolvedTenant)}`
                : '';
            const res = await apiRequest(`/external-integrations${query}`);
            const items = Array.isArray(res?.data) ? res.data : [];
            if (resolvedTenant) {
                set((state) => ({
                    externalIntegrationsByCustomer: {
                        ...state.externalIntegrationsByCustomer,
                        [resolvedTenant]: items,
                    },
                }));
            }
            return items;
        },

        createExternalIntegration: async (customerId, payload) => {
            if (!isApiAuthEnabled()) return null;
            const query = customerId && customerId !== 'All' && customerId !== 'platform'
                ? `?customerId=${encodeURIComponent(customerId)}`
                : '';
            const res = await apiRequest(`/external-integrations${query}`, {
                method: 'POST',
                body: payload,
            });
            const created = res?.data;
            if (created && customerId) {
                set((state) => ({
                    externalIntegrationsByCustomer: {
                        ...state.externalIntegrationsByCustomer,
                        [customerId]: [created, ...(state.externalIntegrationsByCustomer[customerId] || [])],
                    },
                }));
            }
            return created;
        },

        updateExternalIntegration: async (customerId, softwareId, updates) => {
            if (isApiAuthEnabled()) {
                const query = customerId && customerId !== 'All' && customerId !== 'platform'
                    ? `?customerId=${encodeURIComponent(customerId)}`
                    : '';
                const res = await apiRequest(`/external-integrations/${softwareId}${query}`, {
                    method: 'PATCH',
                    body: {
                        ...(updates.softwareName !== undefined ? { softwareName: updates.softwareName } : {}),
                        ...(updates.category !== undefined ? { category: updates.category } : {}),
                        ...(updates.apiEndpoint !== undefined ? { apiEndpoint: updates.apiEndpoint } : {}),
                        ...(updates.authType !== undefined ? { authType: updates.authType } : {}),
                        ...(updates.apiKey !== undefined ? { apiKey: updates.apiKey } : {}),
                        ...(updates.enabled !== undefined ? { enabled: Boolean(updates.enabled) } : {}),
                        ...(updates.mappings !== undefined
                            ? { mappings: updates.mappings }
                            : updates.customerMapping || updates.appointmentMapping || updates.paymentMapping
                              ? {
                                    mappings: {
                                        ...(updates.customerMapping ? { customerMapping: updates.customerMapping } : {}),
                                        ...(updates.appointmentMapping ? { appointmentMapping: updates.appointmentMapping } : {}),
                                        ...(updates.paymentMapping ? { paymentMapping: updates.paymentMapping } : {}),
                                    },
                                }
                              : {}),
                        ...(updates.syncPreferences !== undefined ? { syncPreferences: updates.syncPreferences } : {}),
                    },
                });
                const saved = res?.data;
                if (saved && customerId) {
                    set((state) => ({
                        externalIntegrationsByCustomer: {
                            ...state.externalIntegrationsByCustomer,
                            [customerId]: (state.externalIntegrationsByCustomer[customerId] || []).map((item) =>
                                item.id === softwareId ? saved : item
                            ),
                        },
                    }));
                }
                return saved;
            }
            set((state) => {
                const custObj = state.customers.find((c) => c.id === customerId) || state.customers[0];
                const currentList =
                    state.externalIntegrationsByCustomer[customerId] ||
                    buildDefaultIntegrationsForCustomer(custObj);
                const nextList = currentList.map((item) =>
                    item.id === softwareId ? { ...item, ...updates } : item
                );
                const nextMap = {
                    ...state.externalIntegrationsByCustomer,
                    [customerId]: nextList,
                };
                localStorage.setItem('demo_external_integrations', JSON.stringify(nextMap));
                return { externalIntegrationsByCustomer: nextMap };
            });
        },

        toggleExternalIntegration: async (customerId, softwareId) => {
            if (isApiAuthEnabled()) {
                const list = get().externalIntegrationsByCustomer[customerId] || [];
                const target = list.find((i) => i.id === softwareId);
                return await get().updateExternalIntegration(customerId, softwareId, {
                    enabled: !(target?.enabled),
                });
            }
            set((state) => {
                const custObj = state.customers.find((c) => c.id === customerId) || state.customers[0];
                const currentList =
                    state.externalIntegrationsByCustomer[customerId] ||
                    buildDefaultIntegrationsForCustomer(custObj);
                const nextList = currentList.map((item) =>
                    item.id === softwareId ? { ...item, enabled: !item.enabled } : item
                );
                const nextMap = {
                    ...state.externalIntegrationsByCustomer,
                    [customerId]: nextList,
                };
                localStorage.setItem('demo_external_integrations', JSON.stringify(nextMap));
                return { externalIntegrationsByCustomer: nextMap };
            });
        },

        deleteExternalIntegration: async (customerId, softwareId) => {
            if (isApiAuthEnabled()) {
                const query = customerId && customerId !== 'All' && customerId !== 'platform'
                    ? `?customerId=${encodeURIComponent(customerId)}`
                    : '';
                await apiRequest(`/external-integrations/${softwareId}${query}`, { method: 'DELETE' });
                set((state) => ({
                    externalIntegrationsByCustomer: {
                        ...state.externalIntegrationsByCustomer,
                        [customerId]: (state.externalIntegrationsByCustomer[customerId] || []).filter(
                            (item) => item.id !== softwareId
                        ),
                    },
                }));
            }
        },

        testExternalIntegrationConnection: async (customerId, softwareId, simulateFailure = false) => {
            if (isApiAuthEnabled()) {
                const query = customerId && customerId !== 'All' && customerId !== 'platform'
                    ? `?customerId=${encodeURIComponent(customerId)}`
                    : '';
                const res = await apiRequest(`/external-integrations/${softwareId}/test${query}`, {
                    method: 'POST',
                    body: {},
                });
                await get().fetchExternalIntegrations(customerId);
                return res?.data;
            }
            let outcome = { ok: !simulateFailure };
            set((state) => {
                const custObj = state.customers.find((c) => c.id === customerId) || state.customers[0];
                const currentList =
                    state.externalIntegrationsByCustomer[customerId] ||
                    buildDefaultIntegrationsForCustomer(custObj);
                const target = currentList.find((i) => i.id === softwareId);
                if (!target) return {};

                const now = new Date();
                const dateStr = now.toISOString().split('T')[0];
                const timeStr = `${dateStr} ${now.toTimeString().slice(0, 5)}`;

                const nextList = currentList.map((item) => {
                    if (item.id !== softwareId) return item;
                    return {
                        ...item,
                        connected: !simulateFailure,
                        lastConnectionResult: simulateFailure
                            ? 'Simulated auth error: invalid demo key (401)'
                            : 'Connected (Demo 200 OK)',
                    };
                });
                const nextMap = { ...state.externalIntegrationsByCustomer, [customerId]: nextList };
                localStorage.setItem('demo_external_integrations', JSON.stringify(nextMap));

                const logEntry = {
                    id: `LOG-${Math.floor(1000 + Math.random() * 8999)}`,
                    customerId,
                    customerName: custObj.companyName,
                    softwareId,
                    softwareName: target.softwareName,
                    date: dateStr,
                    timestamp: timeStr,
                    action: 'Connection Test',
                    recordsProcessed: 0,
                    successRecords: 0,
                    failedRecords: 0,
                    status: simulateFailure ? 'Failed' : 'Success',
                    message: simulateFailure
                        ? `Simulated connection test failed for ${target.apiEndpoint}`
                        : `Simulated connection test succeeded for ${target.apiEndpoint}`,
                };
                const nextLogs = [logEntry, ...state.externalSyncLogs];
                localStorage.setItem('demo_external_sync_logs', JSON.stringify(nextLogs));

                outcome = { ok: !simulateFailure, logEntry };
                return {
                    externalIntegrationsByCustomer: nextMap,
                    externalSyncLogs: nextLogs,
                };
            });
            return outcome;
        },

        runExternalSoftwareSync: async (customerId, softwareId, simulatePartialFailure = false) => {
            if (isApiAuthEnabled()) {
                const query = customerId && customerId !== 'All' && customerId !== 'platform'
                    ? `?customerId=${encodeURIComponent(customerId)}`
                    : '';
                const res = await apiRequest(`/external-integrations/${softwareId}/sync${query}`, {
                    method: 'POST',
                });
                const logEntry = res?.data;
                await get().fetchExternalIntegrations(customerId);
                if (logEntry) {
                    set((state) => ({
                        externalSyncLogs: [logEntry, ...state.externalSyncLogs],
                    }));
                }
                return { ok: true, logEntry };
            }
            let result = { ok: false };
            set((state) => {
                const custObj = state.customers.find((c) => c.id === customerId) || state.customers[0];
                const currentList =
                    state.externalIntegrationsByCustomer[customerId] ||
                    buildDefaultIntegrationsForCustomer(custObj);
                const target = currentList.find((i) => i.id === softwareId);
                if (!target) return {};

                const now = new Date();
                const dateStr = now.toISOString().split('T')[0];
                const timeStr = `${dateStr} ${now.toTimeString().slice(0, 5)}`;
                const batchSuccess = simulatePartialFailure ? 7 : 12;
                const batchFailed = simulatePartialFailure ? 2 : 0;

                const nextList = currentList.map((item) => {
                    if (item.id !== softwareId) return item;
                    return {
                        ...item,
                        connected: true,
                        lastSync: timeStr,
                        lastSyncStatus: simulatePartialFailure ? 'Partial Failed' : 'Synced',
                        successCount: (Number(item.successCount) || 0) + batchSuccess,
                        failedCount: (Number(item.failedCount) || 0) + batchFailed,
                    };
                });
                const nextMap = { ...state.externalIntegrationsByCustomer, [customerId]: nextList };
                localStorage.setItem('demo_external_integrations', JSON.stringify(nextMap));

                const logEntry = {
                    id: `LOG-${Math.floor(1000 + Math.random() * 8999)}`,
                    customerId,
                    customerName: custObj.companyName,
                    softwareId,
                    softwareName: target.softwareName,
                    date: dateStr,
                    timestamp: timeStr,
                    action: 'Manual Sync',
                    recordsProcessed: batchSuccess + batchFailed,
                    successRecords: batchSuccess,
                    failedRecords: batchFailed,
                    status: simulatePartialFailure ? 'Failed' : 'Success',
                    message: simulatePartialFailure
                        ? `Synced ${batchSuccess} records; ${batchFailed} failed validation (demo).`
                        : `Synchronized ${batchSuccess} customer, appointment & payment records.`,
                };
                const nextLogs = [logEntry, ...state.externalSyncLogs];
                localStorage.setItem('demo_external_sync_logs', JSON.stringify(nextLogs));

                const nextCustomersPreview = [
                    {
                        id: `EXT-C${Math.floor(300 + Math.random() * 699)}`,
                        customerId,
                        softwareId,
                        softwareName: target.shortName || target.softwareName,
                        name: `Synced Client (${target.category})`,
                        phone: '+1 (555) 602-' + String(Math.floor(1000 + Math.random() * 8999)),
                        email: `sync-${Date.now().toString().slice(-4)}@example.com`,
                        status: simulatePartialFailure ? 'Failed' : 'Synced',
                    },
                    ...(state.externalSyncPreview.customers || []),
                ].slice(0, 20);
                const nextPreview = {
                    ...state.externalSyncPreview,
                    customers: nextCustomersPreview,
                };
                localStorage.setItem('demo_external_sync_preview', JSON.stringify(nextPreview));

                result = { ok: true, logEntry, batchSuccess, batchFailed };
                return {
                    externalIntegrationsByCustomer: nextMap,
                    externalSyncLogs: nextLogs,
                    externalSyncPreview: nextPreview,
                };
            });
            return result;
        },

        retryFailedSyncLog: (logId) => {
            let retriedLog = null;
            set((state) => {
                const targetLog = state.externalSyncLogs.find((l) => l.id === logId);
                if (!targetLog) return {};

                const now = new Date();
                const dateStr = now.toISOString().split('T')[0];
                const timeStr = `${dateStr} ${now.toTimeString().slice(0, 5)}`;
                const recoveredCount = Math.max(1, Number(targetLog.failedRecords) || 1);

                const nextLogs = state.externalSyncLogs.map((l) =>
                    l.id === logId
                        ? {
                              ...l,
                              status: 'Success',
                              action: 'Retry Sync',
                              successRecords: (Number(l.successRecords) || 0) + recoveredCount,
                              failedRecords: 0,
                              timestamp: timeStr,
                              message: `Retry succeeded: ${recoveredCount} previously failed record(s) synchronized.`,
                          }
                        : l
                );
                localStorage.setItem('demo_external_sync_logs', JSON.stringify(nextLogs));

                const custObj = state.customers.find((c) => c.id === targetLog.customerId) || state.customers[0];
                const currentList =
                    state.externalIntegrationsByCustomer[targetLog.customerId] ||
                    buildDefaultIntegrationsForCustomer(custObj);
                const nextList = currentList.map((item) =>
                    item.id === targetLog.softwareId
                        ? {
                              ...item,
                              lastSync: timeStr,
                              lastSyncStatus: 'Synced',
                              successCount: (Number(item.successCount) || 0) + recoveredCount,
                              failedCount: Math.max(0, (Number(item.failedCount) || 0) - recoveredCount),
                          }
                        : item
                );
                const nextMap = {
                    ...state.externalIntegrationsByCustomer,
                    [targetLog.customerId]: nextList,
                };
                localStorage.setItem('demo_external_integrations', JSON.stringify(nextMap));

                const nextPreview = {
                    ...state.externalSyncPreview,
                    customers: (state.externalSyncPreview.customers || []).map((r) =>
                        r.customerId === targetLog.customerId && r.softwareId === targetLog.softwareId
                            ? { ...r, status: 'Synced' }
                            : r
                    ),
                    appointments: (state.externalSyncPreview.appointments || []).map((r) =>
                        r.customerId === targetLog.customerId && r.softwareId === targetLog.softwareId
                            ? { ...r, syncStatus: 'Synced' }
                            : r
                    ),
                };
                localStorage.setItem('demo_external_sync_preview', JSON.stringify(nextPreview));

                retriedLog = nextLogs.find((l) => l.id === logId);
                return {
                    externalSyncLogs: nextLogs,
                    externalIntegrationsByCustomer: nextMap,
                    externalSyncPreview: nextPreview,
                };
            });
            return retriedLog;
        },

        // ====================================================================
        // PHASE 07 — Google Business & Scraper Actions
        // ====================================================================

        fetchGoogleBusinessProfile: async (customerId = null) => {
            if (!isApiAuthEnabled()) return null;
            const resolvedTenant = customerId || get().selectedAccount?.id || get().user?.customerId;
            const query = resolvedTenant && resolvedTenant !== 'All' && resolvedTenant !== 'platform'
                ? `?customerId=${encodeURIComponent(resolvedTenant)}`
                : '';
            const res = await apiRequest(`/google-business${query}`);
            const profile = res?.data;
            if (profile && resolvedTenant) {
                set((state) => ({
                    googleBusinessProfilesByCustomer: {
                        ...state.googleBusinessProfilesByCustomer,
                        [resolvedTenant]: profile,
                    },
                }));
            }
            return profile;
        },

        fetchGooglePlacesSearches: async (customerId = null) => {
            if (!isApiAuthEnabled()) return [];
            const resolvedTenant = customerId || get().selectedAccount?.id || get().user?.customerId;
            const query = resolvedTenant && resolvedTenant !== 'All' && resolvedTenant !== 'platform'
                ? `?customerId=${encodeURIComponent(resolvedTenant)}`
                : '';
            const res = await apiRequest(`/google-places/searches${query}`);
            const rawSearches = Array.isArray(res?.data) ? res.data : [];
            const searches = rawSearches.map((s) => ({
                ...s,
                successful: s.totalFound ?? 0,
                failed: s.status === 'Failed' ? 1 : 0,
                startedAt: s.createdAt ? new Date(s.createdAt).toLocaleString() : '',
                duration: s.completedAt && s.createdAt
                    ? `${Math.max(1, Math.round((new Date(s.completedAt).getTime() - new Date(s.createdAt).getTime()) / 1000))}s`
                    : (s.status === 'Queued' || s.status === 'Working' ? 'Running...' : '—'),
            }));
            if (resolvedTenant) {
                set((state) => ({
                    scraperExecutionHistoryByCustomer: {
                        ...state.scraperExecutionHistoryByCustomer,
                        [resolvedTenant]: searches,
                    },
                }));
            }
            return searches;
        },

        pollGooglePlacesSearch: async (searchId, customerId = null) => {
            if (!isApiAuthEnabled() || !searchId) return null;
            const resolvedTenant = customerId || get().selectedAccount?.id || get().user?.customerId;
            const query = resolvedTenant && resolvedTenant !== 'All' && resolvedTenant !== 'platform'
                ? `?customerId=${encodeURIComponent(resolvedTenant)}`
                : '';
            const res = await apiRequest(`/google-places/searches/${encodeURIComponent(searchId)}${query}`);
            return res?.data || null;
        },

        runGooglePlacesSearch: async (customerId, payload) => {
            if (!isApiAuthEnabled()) return null;
            const query = customerId && customerId !== 'All' && customerId !== 'platform'
                ? `?customerId=${encodeURIComponent(customerId)}`
                : '';
            const res = await apiRequest(`/google-places/search${query}`, {
                method: 'POST',
                body: {
                    keyword: payload.keyword,
                    ...(payload.category ? { category: payload.category } : {}),
                    ...(payload.location ? { location: payload.location } : {}),
                    ...(payload.depth ? { depth: Number(payload.depth) } : {}),
                    ...(payload.extractEmails !== undefined ? { extractEmails: Boolean(payload.extractEmails) } : {}),
                },
            });
            const created = res?.data;
            const raw = created?.search || created;
            if (raw && customerId) {
                const searchRecord = {
                    ...raw,
                    successful: raw.totalFound ?? 0,
                    failed: 0,
                    startedAt: raw.createdAt ? new Date(raw.createdAt).toLocaleString() : new Date().toLocaleString(),
                    duration: 'Running...',
                };
                set((state) => ({
                    scraperExecutionHistoryByCustomer: {
                        ...state.scraperExecutionHistoryByCustomer,
                        [customerId]: [searchRecord, ...(state.scraperExecutionHistoryByCustomer[customerId] || [])],
                    },
                }));
            }
            return created;
        },

        fetchGoogleExtractedBusinesses: async (customerId = null, params = {}) => {
            if (!isApiAuthEnabled()) return [];
            const resolvedTenant = customerId || get().selectedAccount?.id || get().user?.customerId;
            if (!resolvedTenant || resolvedTenant === 'All' || resolvedTenant === 'platform') return [];
            const searchParams = new URLSearchParams();
            searchParams.set('customerId', resolvedTenant);
            searchParams.set('limit', String(params.limit || 100));
            if (params.searchId) searchParams.set('searchId', params.searchId);
            const res = await apiRequest(`/google-places/businesses?${searchParams.toString()}`);
            const items = (Array.isArray(res?.data?.items) ? res.data.items : []).map((b) => ({
                ...b,
                extractedAt: b.extractedAt ? new Date(b.extractedAt).toLocaleString() : '',
            }));
            set((state) => ({
                extractedBusinessesByCustomer: {
                    ...state.extractedBusinessesByCustomer,
                    [resolvedTenant]: items,
                },
            }));
            return items;
        },

        fetchGooglePlacesQuota: async (customerId) => {
            if (!isApiAuthEnabled()) return null;
            const resolvedTenant = customerId || get().selectedAccount?.id || get().user?.customerId;
            const query = resolvedTenant && resolvedTenant !== 'All' && resolvedTenant !== 'platform'
                ? `?customerId=${encodeURIComponent(resolvedTenant)}`
                : '';
            const res = await apiRequest(`/google-places/quota${query}`);
            return res?.data || null;
        },

        fetchGoogleBusinessDetails: async (customerId, businessId) => {
            if (!isApiAuthEnabled()) return null;
            const resolvedTenant = customerId || get().selectedAccount?.id || get().user?.customerId;
            const query = resolvedTenant && resolvedTenant !== 'All' && resolvedTenant !== 'platform'
                ? `?customerId=${encodeURIComponent(resolvedTenant)}`
                : '';
            const res = await apiRequest(`/google-places/businesses/${encodeURIComponent(businessId)}/details${query}`);
            return res?.data || null;
        },

        importGoogleBusinessesToLeads: async (customerId, businessIds, duplicateStrategy = 'skip', compliance = {}) => {
            if (!isApiAuthEnabled()) return null;
            const resolvedTenant = customerId || get().selectedAccount?.id || get().user?.customerId;
            const query = resolvedTenant && resolvedTenant !== 'All' && resolvedTenant !== 'platform'
                ? `?customerId=${encodeURIComponent(resolvedTenant)}`
                : '';
            const res = await apiRequest(`/google-places/businesses/import${query}`, {
                method: 'POST',
                body: {
                    businessIds,
                    duplicateStrategy,
                    ...(compliance?.optInRecorded ? { optInRecorded: true, optInText: compliance.optInText } : {}),
                },
            });
            const summary = res?.data || { imported: 0, updated: 0, skippedNoPhone: 0, duplicates: 0, failed: 0 };
            if ((summary.imported > 0 || summary.updated > 0) && resolvedTenant) {
                const idSet = new Set(businessIds);
                set((state) => ({
                    extractedBusinessesByCustomer: {
                        ...state.extractedBusinessesByCustomer,
                        [resolvedTenant]: (state.extractedBusinessesByCustomer[resolvedTenant] || []).map((item) =>
                            idSet.has(item.id) && item.phone ? { ...item, status: 'Imported' } : item
                        ),
                    },
                }));
                get().fetchLeads().catch(() => {});
            }
            return summary;
        },

        exportGoogleBusinessesCsv: async (customerId) => {
            if (!isApiAuthEnabled()) return '';
            const resolvedTenant = customerId || get().selectedAccount?.id || get().user?.customerId;
            const query = resolvedTenant && resolvedTenant !== 'All' && resolvedTenant !== 'platform'
                ? `?customerId=${encodeURIComponent(resolvedTenant)}`
                : '';
            return apiDownloadText(`/google-places/businesses/export${query}`);
        },

        updateGoogleBusinessProfile: async (customerId, updates) => {
            if (isApiAuthEnabled()) {
                const query = customerId && customerId !== 'All' && customerId !== 'platform'
                    ? `?customerId=${encodeURIComponent(customerId)}`
                    : '';
                const res = await apiRequest(`/google-business${query}`, {
                    method: 'PUT',
                    body: {
                        ...(updates.status ? { status: updates.status } : {}),
                        ...(updates.googleEmail !== undefined ? { googleEmail: updates.googleEmail } : {}),
                        ...(updates.placeId !== undefined ? { placeId: updates.placeId } : {}),
                        ...(updates.locationName !== undefined ? { locationName: updates.locationName } : {}),
                    },
                });
                const saved = res?.data;
                set((state) => ({
                    googleBusinessProfilesByCustomer: {
                        ...state.googleBusinessProfilesByCustomer,
                        [customerId]: saved,
                    },
                }));
                return saved;
            }
            let updatedProfile = null;
            set((state) => {
                const current = state.googleBusinessProfilesByCustomer[customerId] || {
                    customerId,
                    customerName: state.customers.find((c) => c.id === customerId)?.companyName || 'Customer',
                    status: 'disconnected',
                };
                updatedProfile = { ...current, ...updates };
                const nextMap = {
                    ...state.googleBusinessProfilesByCustomer,
                    [customerId]: updatedProfile,
                };
                localStorage.setItem('demo_google_business_profiles', JSON.stringify(nextMap));
                return { googleBusinessProfilesByCustomer: nextMap };
            });
            return updatedProfile;
        },

        connectGoogleBusiness: async (customerId, profileData = {}) => {
            if (isApiAuthEnabled()) {
                return await get().updateGoogleBusinessProfile(customerId, {
                    status: 'connected',
                    googleEmail: profileData.googleEmail || null,
                    placeId: profileData.placeId || null,
                    locationName: profileData.locationName || null,
                });
            }
            let resultProfile = null;
            set((state) => {
                const targetCustomer = state.customers.find((c) => c.id === customerId);
                const current = state.googleBusinessProfilesByCustomer[customerId] || {};
                const nowStr = new Date().toLocaleDateString('en-GB', {
                    day: 'numeric',
                    month: 'short',
                    year: 'numeric',
                    hour: '2-digit',
                    minute: '2-digit',
                });
                resultProfile = {
                    customerId,
                    customerName: targetCustomer?.companyName || current.customerName || 'Customer',
                    status: 'connected',
                    accountName: profileData.accountName || current.accountName || `${targetCustomer?.companyName || 'Business'} Official`,
                    googleEmail: profileData.googleEmail || current.googleEmail || `admin@${String(targetCustomer?.companyName || 'business').toLowerCase().replace(/\s+/g, '')}.com`,
                    placeId: profileData.placeId || current.placeId || `ChIJ${Math.random().toString(36).substring(2, 10).toUpperCase()}`,
                    locationName: profileData.locationName || current.locationName || `${targetCustomer?.companyName || 'Business'} Location`,
                    category: profileData.category || current.category || 'Digital Marketing & IT',
                    address: profileData.address || current.address || 'Tech Park Zone, Commercial Hub, Mumbai, MH 400001',
                    phone: profileData.phone || current.phone || '+91 98200 12345',
                    website: profileData.website || current.website || 'https://example.com',
                    rating: profileData.rating || current.rating || 4.8,
                    reviewCount: profileData.reviewCount || current.reviewCount || 120,
                    isVerified: true,
                    lastSync: nowStr,
                };
                const nextMap = {
                    ...state.googleBusinessProfilesByCustomer,
                    [customerId]: resultProfile,
                };
                localStorage.setItem('demo_google_business_profiles', JSON.stringify(nextMap));
                return { googleBusinessProfilesByCustomer: nextMap };
            });
            return resultProfile;
        },

        disconnectGoogleBusiness: async (customerId) => {
            if (isApiAuthEnabled()) {
                return await get().updateGoogleBusinessProfile(customerId, {
                    status: 'disconnected',
                });
            }
            let disconnectedProfile = null;
            set((state) => {
                const current = state.googleBusinessProfilesByCustomer[customerId];
                if (!current) return {};
                disconnectedProfile = {
                    ...current,
                    status: 'disconnected',
                    isVerified: false,
                };
                const nextMap = {
                    ...state.googleBusinessProfilesByCustomer,
                    [customerId]: disconnectedProfile,
                };
                localStorage.setItem('demo_google_business_profiles', JSON.stringify(nextMap));
                return { googleBusinessProfilesByCustomer: nextMap };
            });
            return disconnectedProfile;
        },

        testGoogleBusinessConnection: (customerId, simulateFail = false) => {
            if (simulateFail) {
                return {
                    success: false,
                    message: 'Simulated connection failure: Google Business API token expired or unauthorized.',
                };
            }
            return {
                success: true,
                message: 'Google Business connection verified: OAuth tokens active, Place API responsive (200 OK).',
            };
        },

        addScraperExecution: (customerId, executionRecord) => {
            let newLog = null;
            set((state) => {
                const currentList = state.scraperExecutionHistoryByCustomer[customerId] || [];
                const nextId = `RUN-${1000 + currentList.length + 1}`;
                newLog = {
                    id: executionRecord.id || nextId,
                    keyword: executionRecord.keyword || 'General Business',
                    category: executionRecord.category || 'All Categories',
                    location: executionRecord.location || 'Global',
                    status: executionRecord.status || 'Completed',
                    totalFound: Number(executionRecord.totalFound) || 0,
                    successful: Number(executionRecord.successful) || 0,
                    failed: Number(executionRecord.failed) || 0,
                    startedAt: executionRecord.startedAt || new Date().toLocaleString(),
                    duration: executionRecord.duration || '15s',
                };
                const nextHistory = [newLog, ...currentList];
                const nextMap = {
                    ...state.scraperExecutionHistoryByCustomer,
                    [customerId]: nextHistory,
                };
                localStorage.setItem('demo_scraper_executions', JSON.stringify(nextMap));
                return { scraperExecutionHistoryByCustomer: nextMap };
            });
            return newLog;
        },

        addExtractedBusinesses: (customerId, newBusinesses) => {
            set((state) => {
                const currentList = state.extractedBusinessesByCustomer[customerId] || [];
                const formatted = (Array.isArray(newBusinesses) ? newBusinesses : [newBusinesses]).map((item, idx) => ({
                    ...item,
                    id: item.id || `gmb-${Date.now()}-${idx}`,
                    status: item.status || 'Extracted',
                    source: item.source || 'Google Business Scraper',
                    extractedAt: item.extractedAt || new Date().toLocaleString(),
                }));
                const nextList = [...formatted, ...currentList];
                const nextMap = {
                    ...state.extractedBusinessesByCustomer,
                    [customerId]: nextList,
                };
                localStorage.setItem('demo_extracted_businesses', JSON.stringify(nextMap));
                return { extractedBusinessesByCustomer: nextMap };
            });
        },

        deleteExtractedBusiness: async (customerId, businessIdOrIds) => {
            const ids = Array.isArray(businessIdOrIds) ? businessIdOrIds : [businessIdOrIds];
            if (isApiAuthEnabled()) {
                const query = customerId && customerId !== 'All' && customerId !== 'platform'
                    ? `?customerId=${encodeURIComponent(customerId)}`
                    : '';
                await apiRequest(`/google-places/businesses${query}`, {
                    method: 'DELETE',
                    body: { ids },
                });
                const idSet = new Set(ids);
                set((state) => ({
                    extractedBusinessesByCustomer: {
                        ...state.extractedBusinessesByCustomer,
                        [customerId]: (state.extractedBusinessesByCustomer[customerId] || []).filter(
                            (b) => !idSet.has(b.id)
                        ),
                    },
                }));
                return;
            }
            const idSet = new Set(ids);
            set((state) => {
                const currentList = state.extractedBusinessesByCustomer[customerId] || [];
                const nextList = currentList.filter((b) => !idSet.has(b.id));
                const nextMap = {
                    ...state.extractedBusinessesByCustomer,
                    [customerId]: nextList,
                };
                localStorage.setItem('demo_extracted_businesses', JSON.stringify(nextMap));
                return { extractedBusinessesByCustomer: nextMap };
            });
        },

        updateExtractedBusinessStatus: (customerId, businessIds, status = 'Imported') => {
            const idSet = new Set(Array.isArray(businessIds) ? businessIds : [businessIds]);
            set((state) => {
                const currentList = state.extractedBusinessesByCustomer[customerId] || [];
                const nextList = currentList.map((item) =>
                    idSet.has(item.id) ? { ...item, status } : item
                );
                const nextMap = {
                    ...state.extractedBusinessesByCustomer,
                    [customerId]: nextList,
                };
                localStorage.setItem('demo_extracted_businesses', JSON.stringify(nextMap));
                return { extractedBusinessesByCustomer: nextMap };
            });
        },

        // ====================================================================
        // PHASE 08 — Meta Tech Partner Onboarding Actions
        // ====================================================================

        updateMetaBusinessInfo: (updates) => {
            set((state) => {
                const nextObj = {
                    ...state.metaTechPartnerOnboarding,
                    businessInfo: {
                        ...state.metaTechPartnerOnboarding.businessInfo,
                        ...updates,
                    },
                };
                localStorage.setItem('demo_meta_tech_partner', JSON.stringify(nextObj));
                return { metaTechPartnerOnboarding: nextObj };
            });
        },

        updateMetaVerificationChecklist: (checklistId, status) => {
            set((state) => {
                const current = state.metaTechPartnerOnboarding;
                const nextChecklist = current.verificationChecklist.map((item) =>
                    item.id === checklistId ? { ...item, status } : item
                );
                const nextObj = {
                    ...current,
                    verificationChecklist: nextChecklist,
                };
                localStorage.setItem('demo_meta_tech_partner', JSON.stringify(nextObj));
                return { metaTechPartnerOnboarding: nextObj };
            });
        },

        uploadMetaDocument: (docData) => {
            set((state) => {
                const current = state.metaTechPartnerOnboarding;
                const existingIndex = current.documents.findIndex((d) => d.id === docData.id || d.title === docData.title);
                let nextDocs;
                const timestampStr = new Date().toLocaleDateString('en-GB', {
                    day: 'numeric',
                    month: 'short',
                    year: 'numeric',
                    hour: '2-digit',
                    minute: '2-digit',
                });
                const newDocItem = {
                    id: docData.id || `doc-${Date.now()}`,
                    title: docData.title || 'Supporting Verification Document',
                    filename: docData.filename || 'uploaded_document.pdf',
                    size: docData.size || '1.2 MB',
                    mimeType: docData.mimeType || 'application/pdf',
                    status: docData.status || 'Verified',
                    uploadedAt: timestampStr,
                    hash: `sha256-${Math.random().toString(36).substring(2, 18)}`,
                };
                if (existingIndex >= 0) {
                    nextDocs = [...current.documents];
                    nextDocs[existingIndex] = newDocItem;
                } else {
                    nextDocs = [...current.documents, newDocItem];
                }
                const nextActivity = [
                    {
                        id: `act-${Date.now()}`,
                        action: 'Document Uploaded',
                        details: `Uploaded ${newDocItem.title} (${newDocItem.filename}).`,
                        timestamp: timestampStr,
                        performedBy: 'Super Admin',
                    },
                    ...current.activityHistory,
                ];
                const nextObj = {
                    ...current,
                    documents: nextDocs,
                    activityHistory: nextActivity,
                };
                localStorage.setItem('demo_meta_tech_partner', JSON.stringify(nextObj));
                return { metaTechPartnerOnboarding: nextObj };
            });
        },

        deleteMetaDocument: (docId) => {
            set((state) => {
                const current = state.metaTechPartnerOnboarding;
                const nextDocs = current.documents.filter((d) => d.id !== docId);
                const nextObj = { ...current, documents: nextDocs };
                localStorage.setItem('demo_meta_tech_partner', JSON.stringify(nextObj));
                return { metaTechPartnerOnboarding: nextObj };
            });
        },

        toggleMetaPermission: (permId) => {
            set((state) => {
                const current = state.metaTechPartnerOnboarding;
                const nextPerms = current.permissions.map((p) =>
                    p.id === permId ? { ...p, approved: !p.approved } : p
                );
                const nextObj = { ...current, permissions: nextPerms };
                localStorage.setItem('demo_meta_tech_partner', JSON.stringify(nextObj));
                return { metaTechPartnerOnboarding: nextObj };
            });
        },

        saveMetaOnboardingDraft: (formData = {}) => {
            set((state) => {
                const current = state.metaTechPartnerOnboarding;
                const timestampStr = new Date().toLocaleDateString('en-GB', {
                    day: 'numeric',
                    month: 'short',
                    year: 'numeric',
                    hour: '2-digit',
                    minute: '2-digit',
                });
                const nextObj = {
                    ...current,
                    status: 'Draft',
                    businessInfo: {
                        ...current.businessInfo,
                        ...formData,
                    },
                    activityHistory: [
                        {
                            id: `act-${Date.now()}`,
                            action: 'Draft Saved',
                            details: 'Application details saved locally in draft state.',
                            timestamp: timestampStr,
                            performedBy: 'Super Admin',
                        },
                        ...current.activityHistory,
                    ],
                };
                localStorage.setItem('demo_meta_tech_partner', JSON.stringify(nextObj));
                return { metaTechPartnerOnboarding: nextObj };
            });
        },

        simulateMetaSubmission: () => {
            set((state) => {
                const current = state.metaTechPartnerOnboarding;
                const timestampStr = new Date().toLocaleDateString('en-GB', {
                    day: 'numeric',
                    month: 'short',
                    year: 'numeric',
                    hour: '2-digit',
                    minute: '2-digit',
                });
                const nextObj = {
                    ...current,
                    status: 'Under Review',
                    rejectionReason: '',
                    progressPercentage: 85,
                    activityHistory: [
                        {
                            id: `act-${Date.now()}`,
                            action: 'Application Submitted',
                            details: 'Simulated submission dispatched for Meta compliance review.',
                            timestamp: timestampStr,
                            performedBy: 'Super Admin',
                        },
                        ...current.activityHistory,
                    ],
                };
                localStorage.setItem('demo_meta_tech_partner', JSON.stringify(nextObj));
                return { metaTechPartnerOnboarding: nextObj };
            });
        },

        simulateMetaApproval: () => {
            set((state) => {
                const current = state.metaTechPartnerOnboarding;
                const timestampStr = new Date().toLocaleDateString('en-GB', {
                    day: 'numeric',
                    month: 'short',
                    year: 'numeric',
                    hour: '2-digit',
                    minute: '2-digit',
                });
                const nextObj = {
                    ...current,
                    status: 'Approved',
                    rejectionReason: '',
                    progressPercentage: 100,
                    verificationChecklist: current.verificationChecklist.map((item) => ({ ...item, status: 'Verified' })),
                    permissions: current.permissions.map((p) => ({ ...p, approved: true })),
                    activityHistory: [
                        {
                            id: `act-${Date.now()}`,
                            action: 'Status: Approved',
                            details: 'Application approved! Granted Meta Verified Tech Partner tier.',
                            timestamp: timestampStr,
                            performedBy: 'Simulated Meta Reviewer',
                        },
                        ...current.activityHistory,
                    ],
                };
                localStorage.setItem('demo_meta_tech_partner', JSON.stringify(nextObj));
                return { metaTechPartnerOnboarding: nextObj };
            });
        },

        simulateMetaRejection: (reason = 'Address verification document blurry or mismatched with corporate registry.') => {
            set((state) => {
                const current = state.metaTechPartnerOnboarding;
                const timestampStr = new Date().toLocaleDateString('en-GB', {
                    day: 'numeric',
                    month: 'short',
                    year: 'numeric',
                    hour: '2-digit',
                    minute: '2-digit',
                });
                const nextObj = {
                    ...current,
                    status: 'Rejected',
                    rejectionReason: reason,
                    progressPercentage: 55,
                    verificationChecklist: current.verificationChecklist.map((item) =>
                        item.id === 'vc-2' ? { ...item, status: 'Action Required (Rejected)' } : item
                    ),
                    activityHistory: [
                        {
                            id: `act-${Date.now()}`,
                            action: 'Status: Rejected',
                            details: `Simulated rejection: ${reason}`,
                            timestamp: timestampStr,
                            performedBy: 'Simulated Meta Compliance Bot',
                        },
                        ...current.activityHistory,
                    ],
                };
                localStorage.setItem('demo_meta_tech_partner', JSON.stringify(nextObj));
                return { metaTechPartnerOnboarding: nextObj };
            });
        },

        resubmitMetaApplication: () => {
            set((state) => {
                const current = state.metaTechPartnerOnboarding;
                const timestampStr = new Date().toLocaleDateString('en-GB', {
                    day: 'numeric',
                    month: 'short',
                    year: 'numeric',
                    hour: '2-digit',
                    minute: '2-digit',
                });
                const nextObj = {
                    ...current,
                    status: 'Under Review',
                    rejectionReason: '',
                    progressPercentage: 90,
                    verificationChecklist: current.verificationChecklist.map((item) => ({ ...item, status: 'Pending Review' })),
                    activityHistory: [
                        {
                            id: `act-${Date.now()}`,
                            action: 'Application Resubmitted',
                            details: 'Resubmitted updated verification documents following rejection feedback.',
                            timestamp: timestampStr,
                            performedBy: 'Super Admin',
                        },
                        ...current.activityHistory,
                    ],
                };
                localStorage.setItem('demo_meta_tech_partner', JSON.stringify(nextObj));
                return { metaTechPartnerOnboarding: nextObj };
            });
        },

        login: (backendRole, userData, customerAccount = null) => {
            const displayRole = ROLE_MAP[normalizeRoleKey(backendRole)] || backendRole;
            const resolvedAccount = customerAccount || (
                normalizeRoleKey(backendRole) === 'SUPER_ADMIN'
                    ? PLATFORM_ACCOUNT
                    : mockCustomerAccounts[0]
            );

            // Persist frontend demo session state only (no tokens or credentials)
            localStorage.removeItem('token');
            localStorage.removeItem('refreshToken');
            localStorage.setItem('user', JSON.stringify(userData));
            localStorage.setItem('role', displayRole);
            localStorage.setItem('demo_customer_account', JSON.stringify(resolvedAccount));

            set({
                role: displayRole,
                isAuthenticated: true,
                user: userData,
                selectedAccount: resolvedAccount,
                userId: userData.id,
                country: userData.country || resolvedAccount?.country || 'Global'
            });
        },

        logout: async () => {
            try {
                if (isApiAuthEnabled()) {
                    await api.post('/auth/logout');
                }
            } catch {
                // Always clear local session even if server logout call fails
            } finally {
                disconnectSocketClient();
                clearAccessToken();
                localStorage.removeItem('token');
                localStorage.removeItem('refreshToken');
                localStorage.removeItem('user');
                localStorage.removeItem('role');
                localStorage.removeItem('demo_customer_account');
                set({
                    isAuthenticated: false,
                    user: null,
                    selectedAccount: null,
                    role: 'Super Admin',
                    userId: null,
                    searchTerm: '',
                });
                window.location.href = '/login';
            }
        },

        setCountry: (country) => set({ country }),
        setDateRange: (range) => set({ dateRange: range }),
        setSidebarCollapsed: (collapsed) => set({ sidebarCollapsed: collapsed }),
        setMobileMenuOpen: (open) => set({ mobileMenuOpen: open }),
        setStatusFilter: (status) => set({ statusFilter: status }),
        setTeamMember: (member) => set({ teamMember: member }),
        setSearchTerm: (term) => set({ searchTerm: term }),
        setSelectedLeadId: (id) => set({ selectedLeadId: id }),
    };
})

export default useAppStore


