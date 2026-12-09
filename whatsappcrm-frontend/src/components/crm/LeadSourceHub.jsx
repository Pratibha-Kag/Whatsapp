import React, { useEffect, useRef, useState } from 'react';
import {
    Megaphone,
    Globe,
    Table2,
    CheckCircle2,
    AlertCircle,
    Settings2,
    Zap,
    Send,
    Loader2,
    ArrowUpRight,
    Bot,
    RefreshCw,
    Save,
    Copy,
    CopyCheck,
    ChevronDown,
    ShieldCheck,
    KeyRound,
    Eye,
    EyeOff,
} from 'lucide-react';
import { FaFacebook, FaGoogle } from 'react-icons/fa';
import { Link } from 'react-router-dom';
import useAppStore, { getRolePath, normalizeRoleKey } from '../../store/useStore';
import { apiRequest, isApiAuthEnabled } from '../../services/api';
import { isMetaAppConfigured, launchMetaPagesLogin } from '../../lib/metaSdk';
import {
    filterVisibleLeadSources,
    mergeDetectedSheetHeaders,
    resolveGoogleSyncInterval,
    consumeGoogleSheetsOAuthCallback,
} from '../../lib/leadSourceUtils';
import { toast } from '../ui/Toast';
import DuplicateReviewModal from './DuplicateReviewModal';

const CRM_TARGET_FIELDS = [
    { value: 'name', label: 'Full Name (name)' },
    { value: 'phone', label: 'Phone / WhatsApp (E.164 Normalized phone)' },
    { value: 'email', label: 'Email Address (email)' },
    { value: 'country', label: 'Target Country (country)' },
    { value: 'qualification', label: 'Requirement / Note (qualification)' },
    { value: 'optInText', label: 'WhatsApp Opt-In Consent Text' },
    { value: 'optInTimestamp', label: 'Opt-In Timestamp' },
];

const SOURCE_VISUALS = {
    meta_ads: {
        icon: FaFacebook,
        iconBg: 'bg-blue-500/15 text-blue-400 border-blue-500/25',
    },
    google_ads: {
        icon: FaGoogle,
        iconBg: 'bg-amber-500/15 text-amber-300 border-amber-500/25',
    },
    google_sheets: {
        icon: Table2,
        iconBg: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/25',
    },
    /* Dedicated Website & Landing Forms commented out outside client-approved scope (generic REST API & Webhooks are in External Software):
    website_forms: {
        icon: Globe,
        iconBg: 'bg-purple-500/15 text-purple-300 border-purple-500/25',
    },
    */
};

const CONFIG_LABELS = {
    businessManagerId: 'Business Manager ID',
    adAccountId: 'Ad Account ID',
    pageName: 'Connected Page Name',
    formName: 'Instant Form Name',
    customerCid: 'Google Ads Customer CID',
    campaignName: 'Campaign Name',
    webhookKey: 'Webhook Verification Key',
    formId: 'Form Extension ID',
    spreadsheetId: 'Spreadsheet ID',
    sheetName: 'Worksheet Tab Name',
    syncInterval: 'Polling Interval (Demo)',
    headerRow: 'Header Row Index',
    domain: 'Website / Landing Domain',
    endpointUrl: 'Demo Webhook Endpoint',
    secretHeader: 'Verification Header',
};

const LeadSourceHub = ({
    initialSourceId = 'meta_ads',
    pageTitle = 'Lead Source Integrations',
    pageSubtitle = 'Connect ad networks, spreadsheets & web forms into customer CRM pipelines (Frontend Demo)',
}) => {
    const {
        role,
        user,
        selectedAccount,
        customers,
        users = [],
        fetchUsers,
        leadSources,
        fetchLeadSources,
        leadAutomationConfig,
        updateLeadSource,
        testLeadSourceConnection,
        toggleLeadSource,
        recordLeadSourceSync,
        addCrmLead,
        mergeDuplicateLead,
        updateLeadAutomationConfig,
        getGoogleSheetsOAuthUrl,
        fetchGoogleSpreadsheets,
        fetchGoogleSpreadsheetTabs,
        syncGoogleSheetsNow,
        fetchGoogleAdsWebhookConfig,
        regenerateGoogleAdsWebhookKey,
        discoverMetaPages,
        connectMetaPage,
    } = useAppStore();

    const apiMode = isApiAuthEnabled();
    const resolvedSubtitle =
        apiMode && pageSubtitle.includes('(Frontend Demo)')
            ? 'Connect ad networks & spreadsheets into customer CRM pipelines with workspace-encrypted credentials.'
            : pageSubtitle;
    const isSuperAdmin = normalizeRoleKey(role) === 'SUPER_ADMIN';
    const rolePath = getRolePath(role);
    const defaultCustomerId =
        !isSuperAdmin && user?.customerId
            ? user.customerId
            : selectedAccount?.id && selectedAccount.id !== 'platform'
                ? selectedAccount.id
                : customers[0]?.id || 'cust-001';

    const [activeSourceId, setActiveSourceId] = useState(initialSourceId);
    // Exclude out-of-scope website_forms and internal automation_handoff config record from visible source cards
    const visibleSources = filterVisibleLeadSources(leadSources);
    const activeSource = visibleSources.find((s) => s.id === activeSourceId) || visibleSources[0];

    const [configDraft, setConfigDraft] = useState(activeSource?.config || {});
    const [credentialsDraft, setCredentialsDraft] = useState({
        apiKey: '',
        spreadsheetId: '',
        sheetName: 'Sheet1',
        webhookKey: '',
    });
    const [metaOAuthToken, setMetaOAuthToken] = useState('');
    const [discoveredMetaPages, setDiscoveredMetaPages] = useState([]);
    const [selectedMetaPageId, setSelectedMetaPageId] = useState('');
    const [isMetaConnecting, setIsMetaConnecting] = useState(false);
    const [mappingDraft, setMappingDraft] = useState(activeSource?.fieldMapping || {});
    const [testingId, setTestingId] = useState(null);
    const [gsSpreadsheets, setGsSpreadsheets] = useState([]);
    const [gsTabs, setGsTabs] = useState([]);
    const [gsSyncInterval, setGsSyncInterval] = useState(15);
    const [gsLoading, setGsLoading] = useState(false);
    const [showGsApiFallback, setShowGsApiFallback] = useState(false);
    const [gadsConfig, setGadsConfig] = useState({ webhookUrl: '', googleKey: '', loading: false, regenerating: false });
    const [showGadsKey, setShowGadsKey] = useState(false);

    // Simulated Incoming Lead Form
    const [targetCustomerId, setTargetCustomerId] = useState(defaultCustomerId);
    const [incomingForm, setIncomingForm] = useState({
        name: 'Maya Lin',
        phone: '+1 (555) 318-9022',
        email: 'maya.lin@example.com',
        country: 'USA',
        qualification: 'BSc Computer Science',
    });
    const [lastCapturedBanner, setLastCapturedBanner] = useState(null);

    useEffect(() => {
        fetchLeadSources(targetCustomerId).catch((err) => {
            toast.error(err?.message || 'Failed to load lead sources');
        });
        if (fetchUsers) {
            fetchUsers().catch(() => {});
        }
    }, [fetchLeadSources, fetchUsers, targetCustomerId]);
    const [openMappingField, setOpenMappingField] = useState(null);
    const mappingContainerRef = useRef(null);

    useEffect(() => {
        if (!openMappingField) return;
        const handleOutsideClick = (e) => {
            if (mappingContainerRef.current && !mappingContainerRef.current.contains(e.target)) {
                setOpenMappingField(null);
            }
        };
        document.addEventListener('mousedown', handleOutsideClick);
        return () => document.removeEventListener('mousedown', handleOutsideClick);
    }, [openMappingField]);
    const [duplicateReview, setDuplicateReview] = useState(null);

    useEffect(() => {
        if (typeof window === 'undefined') return;
        const { connected, cleanedSearch } = consumeGoogleSheetsOAuthCallback(window.location.search);
        if (!connected) return;
        setActiveSourceId('google_sheets');
        toast.success('Google account connected successfully!');
        const nextUrl = `${window.location.pathname}${cleanedSearch}${window.location.hash || ''}`;
        window.history.replaceState({}, '', nextUrl);
        fetchLeadSources?.(targetCustomerId);
    }, [targetCustomerId]);

    useEffect(() => {
        if (activeSource) {
            setConfigDraft(activeSource.config || {});
            const rawMapping = activeSource.fieldMapping || {};
            const cleanedMapping = Object.fromEntries(
                Object.entries(rawMapping).filter(
                    ([k]) => !k.startsWith('_') && !['pageId', 'spreadsheetId', 'sheetName'].includes(k)
                )
            );
            setMappingDraft(cleanedMapping);
            setCredentialsDraft({
                apiKey: '',
                spreadsheetId: rawMapping._spreadsheetId || rawMapping.spreadsheetId || '',
                sheetName: rawMapping._sheetName || rawMapping.sheetName || 'Sheet1',
                webhookKey: '',
            });
            if (activeSource.id === 'google_sheets') {
                setGsSyncInterval(resolveGoogleSyncInterval(activeSource.metadata));
            }
        }
    }, [activeSourceId, activeSource]);

    useEffect(() => {
        if (activeSource?.id !== 'google_ads' || !fetchGoogleAdsWebhookConfig) return;
        let cancelled = false;
        setGadsConfig((prev) => ({ ...prev, loading: true }));
        fetchGoogleAdsWebhookConfig(targetCustomerId)
            .then((cfg) => {
                if (cancelled || !cfg) return;
                setGadsConfig({
                    webhookUrl: cfg.webhookUrl || '',
                    googleKey: cfg.googleKey || '',
                    loading: false,
                    regenerating: false,
                });
            })
            .catch((err) => {
                if (cancelled) return;
                setGadsConfig((prev) => ({ ...prev, loading: false }));
                toast.error(err?.message || 'Failed to load Google Ads webhook configuration.');
            });
        return () => {
            cancelled = true;
        };
    }, [activeSource?.id, targetCustomerId, fetchGoogleAdsWebhookConfig]);

    useEffect(() => {
        setMetaOAuthToken('');
        setDiscoveredMetaPages([]);
        setSelectedMetaPageId('');
    }, [targetCustomerId]);

    const handleConnectMetaPages = async () => {
        if (!apiMode) {
            toast.info('Meta Page OAuth requires live API mode and Central Meta App configuration.');
            return;
        }
        if (!isMetaAppConfigured()) {
            toast.error('Central Meta App ID (VITE_META_APP_ID) is not configured yet.');
            return;
        }
        setIsMetaConnecting(true);
        try {
            const loginRes = await launchMetaPagesLogin();
            const res = await discoverMetaPages(loginRes, targetCustomerId);
            setMetaOAuthToken(res?.userAccessToken || '');
            const pages = Array.isArray(res?.pages) ? res.pages : [];
            setDiscoveredMetaPages(pages);
            setSelectedMetaPageId(pages[0]?.id || '');
            if (!pages.length) {
                toast.warning('No Facebook Pages found for this Meta account.');
            } else {
                toast.success(`Found ${pages.length} Facebook Page(s). Select one to connect.`);
            }
        } catch (err) {
            toast.error(err?.message || 'Meta Page OAuth failed.');
        } finally {
            setIsMetaConnecting(false);
        }
    };

    const handleSaveConnectedMetaPage = async () => {
        if (!metaOAuthToken || !selectedMetaPageId) return;
        setIsMetaConnecting(true);
        try {
            await connectMetaPage(
                { userAccessToken: metaOAuthToken, pageId: selectedMetaPageId },
                targetCustomerId
            );
            setDiscoveredMetaPages([]);
            setMetaOAuthToken('');
            setSelectedMetaPageId('');
            toast.success('Facebook Page & linked Instagram account connected for Lead Ads!');
        } catch (err) {
            toast.error(err?.message || 'Failed to connect Facebook Page.');
        } finally {
            setIsMetaConnecting(false);
        }
    };

    const handleDisconnectMetaPage = async () => {
        if (!window.confirm('Disconnect Facebook Page & Instagram Lead Ads from this workspace? Leadgen webhook ingestion will stop until you reconnect.')) {
            return;
        }
        setIsMetaConnecting(true);
        try {
            await updateLeadSource(
                'meta_ads',
                { connected: false, enabled: false, metadata: {} },
                targetCustomerId
            );
            setDiscoveredMetaPages([]);
            setMetaOAuthToken('');
            setSelectedMetaPageId('');
            toast.info('Facebook Page disconnected.');
        } catch (err) {
            toast.error(err?.message || 'Failed to disconnect Facebook Page.');
        } finally {
            setIsMetaConnecting(false);
        }
    };

    const handleSaveConfig = async (e) => {
        e.preventDefault();
        if (!activeSource) return;
        try {
            if (apiMode) {
                const nextMapping = { ...mappingDraft };
                const credsPayload = {};

                if (activeSource.id === 'google_sheets') {
                    if (credentialsDraft.spreadsheetId.trim()) {
                        nextMapping._spreadsheetId = credentialsDraft.spreadsheetId.trim();
                    }
                    if (credentialsDraft.sheetName.trim()) {
                        nextMapping._sheetName = credentialsDraft.sheetName.trim();
                    }
                    if (credentialsDraft.apiKey.trim()) {
                        credsPayload.apiKey = credentialsDraft.apiKey.trim();
                        if (nextMapping._spreadsheetId) {
                            credsPayload.spreadsheetId = nextMapping._spreadsheetId;
                        }
                        if (nextMapping._sheetName) {
                            credsPayload.sheetName = nextMapping._sheetName;
                        }
                    }
                }

                const hasSecret = Object.keys(credsPayload).length > 0;
                const nextMetadata = activeSource.id === 'google_sheets'
                    ? {
                        ...(activeSource.metadata && typeof activeSource.metadata === 'object' ? activeSource.metadata : {}),
                        syncIntervalMinutes: gsSyncInterval,
                    }
                    : undefined;
                await updateLeadSource(
                    activeSource.id,
                    {
                        ...(hasSecret ? { credentials: credsPayload, connected: true, enabled: true } : {}),
                        fieldMapping: nextMapping,
                        ...(nextMetadata !== undefined ? { metadata: nextMetadata } : {}),
                    },
                    targetCustomerId
                );
                setCredentialsDraft((prev) => ({ ...prev, apiKey: '', webhookKey: '' }));
                toast.success(
                    hasSecret
                        ? `${activeSource.name} encrypted credentials & mapping saved.`
                        : `${activeSource.name} configuration & field mapping saved.`
                );
                return;
            }

            await updateLeadSource(activeSource.id, {
                config: configDraft,
                fieldMapping: mappingDraft,
            }, targetCustomerId);
            toast.success(`${activeSource.name} configuration & field mapping saved.`);
        } catch (err) {
            toast.error(err?.message || 'Failed to save lead source configuration');
        }
    };

    const apiBaseUrl =
        import.meta.env.VITE_API_BASE_URL ||
        (typeof window !== 'undefined' ? `${window.location.origin}/api/v1` : '/api/v1');
    const googleAdsWebhookUrl = `${apiBaseUrl.replace(/\/$/, '')}/ingest/google-ads/${encodeURIComponent(
        targetCustomerId || 'workspace-id'
    )}`;

    const handleTestConnection = async () => {
        if (!activeSource) return;
        if (isApiAuthEnabled() && activeSource.id === 'google_sheets') {
            setTestingId(activeSource.id);
            try {
                const query = targetCustomerId ? `?customerId=${encodeURIComponent(targetCustomerId)}` : '';
                const res = await apiRequest(`/lead-sources/google-sheets/sync${query}`, { method: 'POST' });
                await fetchLeadSources(targetCustomerId);
                toast.success(`Google Sheets synced: ${res?.data?.importedLeads ?? 0} new lead(s) imported.`);
            } catch (err) {
                toast.error(err?.message || 'Google Sheets sync failed');
            } finally {
                setTestingId(null);
            }
            return;
        }
        if (isApiAuthEnabled()) {
            setTestingId(activeSource.id);
            try {
                const res = await testLeadSourceConnection(activeSource.id, targetCustomerId);
                if (res?.ok === false) {
                    toast.error(res?.message || `${activeSource.name} connection check failed.`);
                } else {
                    toast.success(res?.message || `${activeSource.name} connection verified.`);
                }
            } catch (err) {
                toast.error(err?.message || `Failed to test ${activeSource.name} connection`);
            } finally {
                setTestingId(null);
            }
            return;
        }
        setTestingId(activeSource.id);
        await new Promise((resolve) => setTimeout(resolve, 400));
        testLeadSourceConnection(activeSource.id);
        setTestingId(null);
        toast.success(`${activeSource.name} simulated connection verified.`);
    };

    const handleSimulateIncoming = async (e) => {
        e.preventDefault();
        if (!activeSource) return;
        if (!incomingForm.name.trim() || !incomingForm.phone.trim()) {
            toast.error('Enter both name and phone for incoming lead.');
            return;
        }

        const assignedCustomerId = isSuperAdmin ? targetCustomerId : defaultCustomerId;
        const assigneeId = leadAutomationConfig?.enabled
            ? leadAutomationConfig.defaultAssigneeId || null
            : null;

        const incomingPayload = {
            name: incomingForm.name.trim(),
            phone: incomingForm.phone.trim(),
            email: incomingForm.email.trim(),
            country: incomingForm.country.trim() || 'Global',
            qualification: incomingForm.qualification.trim() || 'Direct Lead Form',
            source: activeSource.sourceLabel || activeSource.name,
            stage: 'New',
            customerId: assignedCustomerId,
            assigned_to: assigneeId,
        };

        try {
            const res = await addCrmLead(incomingPayload);
            if (res?.duplicate) {
                setDuplicateReview({
                    match: res.duplicate,
                    incomingLead: incomingPayload,
                });
                return;
            }

            if (res?.ok) {
                recordLeadSourceSync(activeSource.id);
                setLastCapturedBanner({
                    leadName: res.lead.name,
                    source: activeSource.name,
                    customerName: res.lead.companyName,
                    automationNote: leadAutomationConfig?.enabled
                        ? `Triggered ${leadAutomationConfig.triggerEvent} -> ${leadAutomationConfig.channel}`
                        : 'Automation paused',
                });
                toast.success(`Incoming ${activeSource.name} lead synced: ${res.lead.name}`);
            }
        } catch (err) {
            toast.error(err?.message || 'Failed to save incoming lead');
        }
    };

    const totalReceived = visibleSources.reduce((sum, s) => sum + (Number(s.receivedCount) || 0), 0);
    const connectedCount = visibleSources.filter((s) => s.connected && s.enabled).length;
    const assignees = (users || []).filter((u) => ['AGENT', 'ADMIN', 'CUSTOMER_ADMIN'].includes(normalizeRoleKey(u.role)));

    return (
        <div className="p-3 sm:p-6 md:p-8 space-y-4 sm:space-y-6 max-w-[1600px] mx-auto pb-12 sm:pb-20 text-white w-full min-w-0 overflow-x-hidden">
            <DuplicateReviewModal
                isOpen={Boolean(duplicateReview)}
                duplicateMatch={duplicateReview?.match}
                incomingLead={duplicateReview?.incomingLead}
                onMerge={() => {
                    if (duplicateReview?.match?.existingLead) {
                        mergeDuplicateLead({
                            existingLeadId: duplicateReview.match.existingLead.id,
                            existingContactId: duplicateReview.match.existingContact?.id || null,
                            incomingLead: duplicateReview.incomingLead,
                        });
                        recordLeadSourceSync(activeSource.id);
                        toast.success(`Merged incoming ${activeSource.name} duplicate into existing lead.`);
                    }
                    setDuplicateReview(null);
                }}
                onSkip={() => {
                    toast.warning('Skipped duplicate incoming lead.');
                    setDuplicateReview(null);
                }}
                onCreateAnyway={() => {
                    if (duplicateReview?.incomingLead) {
                        const res = addCrmLead(duplicateReview.incomingLead, { forceCreate: true });
                        if (res.ok) {
                            recordLeadSourceSync(activeSource.id);
                            setLastCapturedBanner({
                                leadName: res.lead.name,
                                source: activeSource.name,
                                customerName: res.lead.companyName,
                                automationNote: 'Created separately via Duplicate Review',
                            });
                            toast.success(`Created ${res.lead.name} from ${activeSource.name}.`);
                        }
                    }
                    setDuplicateReview(null);
                }}
                onClose={() => setDuplicateReview(null)}
            />

            {/* Header */}
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-3 sm:gap-4">
                <div className="min-w-0">
                    <h1 className="text-xl sm:text-[26px] md:text-[28px] font-bold text-white tracking-tight mb-1 leading-tight break-words">
                        {pageTitle}
                    </h1>
                    <p className="text-xs sm:text-[13px] font-bold text-slate-400 uppercase tracking-wide sm:tracking-widest leading-relaxed break-words">
                        {resolvedSubtitle}
                    </p>
                </div>

                <div className="grid grid-cols-1 min-[380px]:grid-cols-2 sm:flex sm:flex-wrap items-stretch sm:items-center gap-2.5 sm:gap-3 w-full md:w-auto shrink-0">
                    <Link
                        to={`/${rolePath}/leads`}
                        className="w-full sm:w-auto h-full inline-flex items-center justify-center gap-2 min-h-[42px] px-4 py-2 rounded-xl bg-[#1C1F26] border border-[#2D333B] hover:border-[#8B5CF6] text-xs font-bold text-white transition-colors text-center leading-tight"
                    >
                        <span>View CRM Leads</span>
                        <ArrowUpRight size={15} className="shrink-0" />
                    </Link>
                    <button
                        type="button"
                        onClick={handleTestConnection}
                        disabled={testingId === activeSource?.id}
                        className="w-full sm:w-auto h-full inline-flex items-center justify-center gap-2 min-h-[42px] px-4 sm:px-5 py-2 rounded-xl bg-[#8B5CF6] hover:bg-[#7C3AED] text-xs font-black uppercase tracking-wider sm:tracking-widest text-white transition-colors disabled:opacity-60 text-center leading-tight"
                    >
                        {testingId === activeSource?.id ? (
                            <Loader2 size={15} className="animate-spin shrink-0" />
                        ) : (
                            <RefreshCw size={15} className="shrink-0" />
                        )}
                        <span>
                            {isApiAuthEnabled() && activeSource?.id === 'google_sheets'
                                ? 'Sync Google Sheets Now'
                                : 'Test Active Connection'}
                        </span>
                    </button>
                </div>
            </div>

            {/* Summary Strip */}
            <div className="grid grid-cols-2 sm:grid-cols-3 auto-rows-fr gap-2.5 sm:gap-4 items-stretch">
                <div className="h-full flex flex-col justify-between bg-[#1C1F26] border border-[#2D333B] rounded-2xl sm:rounded-[20px] p-3.5 sm:p-5 min-w-0">
                    <p className="text-[10px] font-black uppercase tracking-wider sm:tracking-widest text-slate-400">Active Sources</p>
                    <p className="text-xl sm:text-2xl font-black text-white mt-1">
                        {connectedCount} / {visibleSources.length}
                    </p>
                    <p className="text-[11px] sm:text-xs text-slate-400 mt-0.5 leading-snug break-words">Meta Ads, Google Ads &amp; Google Sheets</p>
                </div>
                <div className="h-full flex flex-col justify-between bg-[#1C1F26] border border-[#2D333B] rounded-2xl sm:rounded-[20px] p-3.5 sm:p-5 min-w-0">
                    <p className="text-[10px] font-black uppercase tracking-wider sm:tracking-widest text-slate-400">Total Leads Received</p>
                    <p className="text-xl sm:text-2xl font-black text-emerald-400 mt-1">{totalReceived.toLocaleString()}</p>
                    <p className="text-[11px] sm:text-xs text-slate-400 mt-0.5 leading-snug break-words">Synced into CRM workspace leads</p>
                </div>
                <div className="h-full flex flex-col justify-between bg-[#1C1F26] border border-[#2D333B] rounded-2xl sm:rounded-[20px] p-3.5 sm:p-5 col-span-2 sm:col-span-1 min-w-0">
                    <p className="text-[10px] font-black uppercase tracking-wider sm:tracking-widest text-slate-400">New-Lead Automation Link</p>
                    <p className="text-base sm:text-lg font-black text-indigo-300 mt-1 break-words">
                        {leadAutomationConfig?.enabled ? 'Active' : 'Paused'} • {leadAutomationConfig?.channel}
                    </p>
                    <p className="text-[11px] sm:text-xs text-slate-400 mt-0.5 leading-snug break-words">{leadAutomationConfig?.triggerEvent}</p>
                </div>
            </div>

            {/* 3 Retained Source Selector Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3 sm:gap-4">
                {visibleSources.map((src) => {
                    const visual = SOURCE_VISUALS[src.id] || {
                        icon: Megaphone,
                        iconBg: 'bg-indigo-500/15 text-indigo-300 border-indigo-500/25',
                    };
                    const IconComp = visual.icon;
                    const isSelected = activeSource?.id === src.id;

                    return (
                        <div
                            key={src.id}
                            className={`bg-[#1C1F26] rounded-2xl p-3.5 sm:p-4 border transition-colors flex flex-col justify-between gap-3 min-w-0 ${
                                isSelected
                                    ? 'border-[#8B5CF6] ring-1 ring-[#8B5CF6]/40'
                                    : 'border-[#2D333B] hover:border-[#4B5563]'
                            }`}
                        >
                            <div className="space-y-2.5 min-w-0">
                                {/* Compact Card Header: Icon + Title/Status Badge + Toggle */}
                                <div className="flex items-start justify-between gap-2.5 min-w-0">
                                    <div className="flex items-start gap-2.5 min-w-0 flex-1">
                                        <div className={`h-10 w-10 rounded-xl border flex items-center justify-center shrink-0 ${visual.iconBg}`}>
                                            <IconComp size={19} />
                                        </div>
                                        <div className="min-w-0 flex-1">
                                            <h3 className="text-[15px] font-bold text-white leading-snug break-words">{src.sourceLabel || src.name}</h3>
                                            <span
                                                className={`inline-flex items-center mt-1 px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider border ${
                                                    src.connected
                                                        ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20'
                                                        : 'bg-slate-500/10 text-slate-400 border-slate-500/20'
                                                }`}
                                            >
                                                {src.connected ? 'Connected' : 'Disconnected'}
                                            </span>
                                        </div>
                                    </div>

                                    <button
                                        type="button"
                                        role="switch"
                                        aria-checked={src.enabled}
                                        aria-label={`Toggle ${src.sourceLabel || src.name}`}
                                        onClick={async () => {
                                            if (apiMode) {
                                                await updateLeadSource(src.id, { enabled: !src.enabled }, targetCustomerId);
                                            } else {
                                                toggleLeadSource(src.id);
                                            }
                                            toast.info(`${src.sourceLabel || src.name} ${src.enabled ? 'disabled' : 'enabled'}.`);
                                        }}
                                        className={`w-11 h-6 rounded-full transition-colors relative shrink-0 mt-0.5 ${
                                            src.enabled ? 'bg-[#8B5CF6]' : 'bg-[#2D333B]'
                                        }`}
                                    >
                                        <div
                                            className={`absolute top-[2px] h-5 w-5 bg-white rounded-full transition-all shadow-sm ${
                                                src.enabled ? 'left-[22px]' : 'left-[2px]'
                                            }`}
                                        />
                                    </button>
                                </div>

                                <p className="text-xs text-slate-400 leading-relaxed break-words">
                                    {apiMode && src.id === 'google_sheets'
                                        ? 'Sync spreadsheet rows into workspace CRM leads with duplicate prevention.'
                                        : src.description}
                                </p>
                            </div>

                            <div className="pt-2.5 border-t border-[#2D333B]/50 space-y-2.5">
                                <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[11px]">
                                    <span className="text-slate-400">
                                        Leads: <strong className="text-white font-semibold">{src.receivedCount}</strong>
                                    </span>
                                    <span className="text-slate-500">Sync: {src.lastSync}</span>
                                </div>
                                <button
                                    type="button"
                                    onClick={() => setActiveSourceId(src.id)}
                                    className={`w-full h-10 px-3.5 rounded-xl text-xs font-bold transition-colors flex items-center justify-center text-center ${
                                        isSelected
                                            ? 'bg-[#8B5CF6] text-white'
                                            : 'bg-[#111318] border border-[#2D333B] text-slate-300 hover:text-white hover:border-[#8B5CF6]'
                                    }`}
                                >
                                    {isSelected ? 'Configuring Source' : `Configure ${src.sourceLabel || src.name}`}
                                </button>
                            </div>
                        </div>
                    );
                })}
            </div>

            {/* Detail Configuration + Simulator + Automation Link */}
            {activeSource && (
                <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 sm:gap-6">
                    {/* Left: Dummy Config Fields & Lead Field Mapping */}
                    <form
                        onSubmit={handleSaveConfig}
                        className="xl:col-span-7 bg-[#1C1F26] border border-[#2D333B] rounded-2xl sm:rounded-[20px] p-3.5 sm:p-6 space-y-4 sm:space-y-6 min-w-0"
                    >
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#2D333B] pb-3.5 sm:pb-4">
                            <div className="flex items-start sm:items-center gap-2.5 sm:gap-3 min-w-0">
                                <div className="h-9 w-9 rounded-xl bg-[#8B5CF6]/15 text-[#8B5CF6] border border-[#8B5CF6]/25 flex items-center justify-center shrink-0">
                                    <Settings2 size={18} />
                                </div>
                                <div className="min-w-0">
                                    <h2 className="text-[15px] sm:text-[16px] font-bold text-white leading-snug">
                                        {activeSource.sourceLabel || activeSource.name} Configuration &amp; Field Mapping
                                    </h2>
                                    <p className="text-xs text-slate-400 mt-0.5">
                                        Status: {activeSource.lastTestStatus} • Last sync {activeSource.lastSync}
                                    </p>
                                </div>
                            </div>

                            {(!apiMode || activeSource.id === 'google_sheets') && (
                                <button
                                    type="button"
                                    onClick={handleTestConnection}
                                    disabled={testingId === activeSource.id}
                                    className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#111318] border border-[#2D333B] hover:border-emerald-500 text-xs font-bold text-emerald-300 transition-colors shrink-0"
                                >
                                    {testingId === activeSource.id ? (
                                        <Loader2 size={13} className="animate-spin" />
                                    ) : (
                                        <CheckCircle2 size={13} />
                                    )}
                                    <span>{apiMode && activeSource.id === 'google_sheets' ? 'Sync Now' : 'Test Connection'}</span>
                                </button>
                            )}
                        </div>

                        {/* Credentials & Source Config Inputs */}
                        {apiMode ? (
                            <div className="space-y-4">
                                <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl bg-[#111318] border border-[#2D333B]">
                                    <div className="flex items-center gap-2 text-xs">
                                        <ShieldCheck
                                            size={15}
                                            className={activeSource.hasCredentials ? 'text-emerald-400' : 'text-amber-400'}
                                        />
                                        <span className="font-bold text-slate-200">
                                            {activeSource.hasCredentials
                                                ? 'Workspace Credentials Encrypted in DB (AES-256-GCM)'
                                                : 'Workspace Credentials Not Configured Yet'}
                                        </span>
                                    </div>
                                    <span className="text-[11px] text-slate-400">
                                        Leave secret fields blank to keep existing saved keys.
                                    </span>
                                </div>

                                {activeSource.id === 'google_sheets' && (
                                    <div className="space-y-4">
                                        <div className="p-3.5 rounded-xl bg-[#111318] border border-[#2D333B] flex flex-wrap items-center justify-between gap-3">
                                            <div>
                                                <p className="text-xs font-bold text-white">
                                                    {activeSource.metadata?.googleEmail
                                                        ? `Connected Google Account: ${activeSource.metadata.googleEmail}`
                                                        : 'Connect Google Account (OAuth 2.0)'}
                                                </p>
                                                <p className="text-[11px] text-slate-400 mt-0.5">
                                                    Auto-syncs spreadsheets beyond 500 rows via BullMQ background scheduler.
                                                </p>
                                            </div>
                                            <div className="flex flex-wrap items-center gap-2">
                                                <button
                                                    type="button"
                                                    onClick={async () => {
                                                        try {
                                                            const url = await getGoogleSheetsOAuthUrl(targetCustomerId);
                                                            if (url) window.location.href = url;
                                                        } catch (err) {
                                                            toast.error(err?.message || 'Google OAuth not configured on server.');
                                                        }
                                                    }}
                                                    className="px-3.5 py-2 rounded-xl bg-[#1877F2] hover:bg-[#166FE5] text-xs font-bold text-white"
                                                >
                                                    {activeSource.metadata?.googleEmail ? 'Reconnect Google' : 'Connect Google Account'}
                                                </button>
                                                {activeSource.metadata?.googleEmail && (
                                                    <button
                                                        type="button"
                                                        disabled={gsLoading}
                                                        onClick={async () => {
                                                            setGsLoading(true);
                                                            try {
                                                                const files = await fetchGoogleSpreadsheets(targetCustomerId);
                                                                setGsSpreadsheets(files);
                                                                toast.success(`Loaded ${files.length} spreadsheet(s).`);
                                                            } catch (err) {
                                                                toast.error(err?.message || 'Failed to load Drive spreadsheets.');
                                                            } finally {
                                                                setGsLoading(false);
                                                            }
                                                        }}
                                                        className="px-3 py-2 rounded-xl bg-[#1C1F26] border border-[#2D333B] hover:border-emerald-500 text-xs font-bold text-emerald-300"
                                                    >
                                                        {gsLoading ? 'Loading...' : 'Load Spreadsheets'}
                                                    </button>
                                                )}
                                                <button
                                                    type="button"
                                                    disabled={gsLoading}
                                                    onClick={async () => {
                                                        setGsLoading(true);
                                                        try {
                                                            const res = await syncGoogleSheetsNow(targetCustomerId);
                                                            toast.success(`Synced ${res.syncedRows} row(s), imported ${res.importedLeads} new lead(s).`);
                                                        } catch (err) {
                                                            toast.error(err?.message || 'Google Sheets sync failed.');
                                                        } finally {
                                                            setGsLoading(false);
                                                        }
                                                    }}
                                                    className="px-3 py-2 rounded-xl bg-emerald-500/15 border border-emerald-500/30 hover:bg-emerald-500/25 text-xs font-bold text-emerald-300"
                                                >
                                                    Sync Now
                                                </button>
                                            </div>
                                        </div>

                                        {gsSpreadsheets.length > 0 && (
                                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                                <div>
                                                    <label className="text-[10px] font-black uppercase tracking-widest text-slate-400 block mb-1">
                                                        Select Spreadsheet
                                                    </label>
                                                    <select
                                                        value={credentialsDraft.spreadsheetId}
                                                        onChange={async (e) => {
                                                            const id = e.target.value;
                                                            setCredentialsDraft((prev) => ({ ...prev, spreadsheetId: id }));
                                                            if (id) {
                                                                try {
                                                                    const meta = await fetchGoogleSpreadsheetTabs(id, '', targetCustomerId);
                                                                    setGsTabs(meta.tabs || []);
                                                                    if (meta.selectedTab) {
                                                                        setCredentialsDraft((prev) => ({ ...prev, sheetName: meta.selectedTab }));
                                                                    }
                                                                    if (Array.isArray(meta.headers) && meta.headers.length > 0) {
                                                                        setMappingDraft((prev) => mergeDetectedSheetHeaders(prev, meta.headers));
                                                                    }
                                                                } catch (err) {
                                                                    toast.error(err?.message || 'Failed to load worksheet tabs.');
                                                                }
                                                            }
                                                        }}
                                                        className="w-full min-h-[40px] bg-[#111318] border border-[#2D333B] rounded-xl px-3 py-2 text-xs text-white"
                                                    >
                                                        <option value="">-- Choose Spreadsheet --</option>
                                                        {gsSpreadsheets.map((f) => (
                                                            <option key={f.id} value={f.id}>{f.name}</option>
                                                        ))}
                                                    </select>
                                                </div>
                                                <div>
                                                    <label className="text-[10px] font-black uppercase tracking-widest text-slate-400 block mb-1">
                                                        Worksheet Tab
                                                    </label>
                                                    <select
                                                        value={credentialsDraft.sheetName}
                                                        onChange={async (e) => {
                                                            const nextTab = e.target.value;
                                                            setCredentialsDraft((prev) => ({ ...prev, sheetName: nextTab }));
                                                            if (credentialsDraft.spreadsheetId && nextTab) {
                                                                try {
                                                                    const meta = await fetchGoogleSpreadsheetTabs(
                                                                        credentialsDraft.spreadsheetId,
                                                                        nextTab,
                                                                        targetCustomerId
                                                                    );
                                                                    if (Array.isArray(meta.headers) && meta.headers.length > 0) {
                                                                        setMappingDraft((prev) => mergeDetectedSheetHeaders(prev, meta.headers));
                                                                    }
                                                                } catch (err) {
                                                                    toast.error(err?.message || 'Failed to load worksheet headers.');
                                                                }
                                                            }
                                                        }}
                                                        className="w-full min-h-[40px] bg-[#111318] border border-[#2D333B] rounded-xl px-3 py-2 text-xs text-white"
                                                    >
                                                        {gsTabs.length > 0 ? (
                                                            gsTabs.map((t) => (
                                                                <option key={t.sheetId} value={t.title}>{t.title}</option>
                                                            ))
                                                        ) : (
                                                            <option value={credentialsDraft.sheetName || 'Sheet1'}>{credentialsDraft.sheetName || 'Sheet1'}</option>
                                                        )}
                                                    </select>
                                                </div>
                                            </div>
                                        )}

                                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4">
                                            <div className="space-y-1 min-w-0">
                                                <label htmlFor="cred-gs-sheetid" className="text-[10px] font-black uppercase tracking-widest text-slate-400 block">
                                                    Spreadsheet ID
                                                </label>
                                                <input
                                                    id="cred-gs-sheetid"
                                                    type="text"
                                                    value={credentialsDraft.spreadsheetId}
                                                    onChange={(e) =>
                                                        setCredentialsDraft((prev) => ({ ...prev, spreadsheetId: e.target.value }))
                                                    }
                                                    placeholder="1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74Og..."
                                                    className="w-full min-h-[40px] bg-[#111318] border border-[#2D333B] rounded-xl px-3.5 py-2 text-xs font-mono text-white focus:outline-none focus:border-[#8B5CF6]"
                                                />
                                            </div>
                                            <div className="space-y-1 min-w-0">
                                                <label htmlFor="cred-gs-tab" className="text-[10px] font-black uppercase tracking-widest text-slate-400 block">
                                                    Worksheet Tab Name
                                                </label>
                                                <input
                                                    id="cred-gs-tab"
                                                    type="text"
                                                    value={credentialsDraft.sheetName}
                                                    onChange={(e) =>
                                                        setCredentialsDraft((prev) => ({ ...prev, sheetName: e.target.value }))
                                                    }
                                                    placeholder="Sheet1"
                                                    className="w-full min-h-[40px] bg-[#111318] border border-[#2D333B] rounded-xl px-3.5 py-2 text-xs font-semibold text-white focus:outline-none focus:border-[#8B5CF6]"
                                                />
                                            </div>
                                            <div className="space-y-1 min-w-0">
                                                <label htmlFor="cred-gs-interval" className="text-[10px] font-black uppercase tracking-widest text-slate-400 block">
                                                    Auto-Sync Interval
                                                </label>
                                                <select
                                                    id="cred-gs-interval"
                                                    value={gsSyncInterval}
                                                    onChange={(e) => setGsSyncInterval(Number(e.target.value))}
                                                    className="w-full min-h-[40px] bg-[#111318] border border-[#2D333B] rounded-xl px-3 py-2 text-xs text-white"
                                                >
                                                    <option value={5}>Every 5 minutes</option>
                                                    <option value={15}>Every 15 minutes</option>
                                                    <option value={60}>Every 60 minutes</option>
                                                </select>
                                            </div>
                                        </div>

                                        <div>
                                            <button
                                                type="button"
                                                onClick={() => setShowGsApiFallback((p) => !p)}
                                                className="text-[11px] font-bold text-indigo-400 hover:text-indigo-300"
                                            >
                                                {showGsApiFallback ? 'Hide Public Sheet API Key Fallback ▲' : 'Use Public Sheet API Key Fallback ▼'}
                                            </button>
                                            {showGsApiFallback && (
                                                <div className="mt-2 space-y-1">
                                                    <label htmlFor="cred-gs-apikey" className="text-[10px] font-black uppercase tracking-widest text-slate-400 flex items-center gap-1.5">
                                                        <KeyRound size={11} />
                                                        <span>Google Sheets API Key (Public Sheets Only)</span>
                                                    </label>
                                                    <input
                                                        id="cred-gs-apikey"
                                                        type="password"
                                                        value={credentialsDraft.apiKey}
                                                        onChange={(e) =>
                                                            setCredentialsDraft((prev) => ({ ...prev, apiKey: e.target.value }))
                                                        }
                                                        placeholder={
                                                            activeSource.hasCredentials
                                                                ? '•••••••• (encrypted in DB — enter new key to rotate)'
                                                                : 'AIzaSy...'
                                                        }
                                                        className="w-full min-h-[40px] bg-[#111318] border border-[#2D333B] rounded-xl px-3.5 py-2 text-xs font-mono text-white focus:outline-none focus:border-[#8B5CF6]"
                                                    />
                                                </div>
                                            )}
                                        </div>
                                    </div>
                                )}

                                {activeSource.id === 'google_ads' && (
                                    <div className="space-y-3">
                                        <div className="p-3 rounded-xl bg-indigo-500/10 border border-indigo-500/20 text-xs text-slate-200 space-y-1">
                                            <p className="font-bold text-indigo-200">
                                                Google Ads Lead Form Webhook Setup
                                            </p>
                                            <ol className="list-decimal list-inside space-y-0.5 text-[11px] text-slate-300">
                                                <li>In Google Ads, open your campaign → <strong>Assets</strong> → <strong>Lead form</strong> → <strong>Export leads from Google Ads</strong> → <strong>Webhook integration</strong>.</li>
                                                <li>Paste the <strong>CRM Webhook URL</strong> below into the Google Ads <strong>Webhook URL</strong> field.</li>
                                                <li>Paste the <strong>Google Key (google_key)</strong> below into the Google Ads <strong>Key</strong> field.</li>
                                                <li>Use <strong>Send test data</strong> in Google Ads or click <strong>Test Connection</strong> below to verify leads flow into Shared Leads.</li>
                                            </ol>
                                        </div>

                                        <div className="space-y-1">
                                            <label className="text-[10px] font-black uppercase tracking-widest text-slate-400 block">
                                                CRM Webhook URL (Copy into Google Ads)
                                            </label>
                                            <div className="flex items-center gap-2">
                                                <input
                                                    type="text"
                                                    readOnly
                                                    value={gadsConfig.webhookUrl || googleAdsWebhookUrl}
                                                    className="flex-1 min-h-[40px] bg-[#111318] border border-[#2D333B] rounded-xl px-3.5 py-2 text-xs font-mono text-indigo-300"
                                                />
                                                <button
                                                    type="button"
                                                    onClick={() => {
                                                        const url = gadsConfig.webhookUrl || googleAdsWebhookUrl;
                                                        navigator.clipboard?.writeText(url);
                                                        toast.success('CRM Webhook URL copied.');
                                                    }}
                                                    className="min-h-[40px] px-3.5 rounded-xl bg-[#111318] border border-[#2D333B] hover:border-[#8B5CF6] text-xs font-bold text-slate-200 flex items-center gap-1.5 shrink-0"
                                                >
                                                    <Copy size={13} />
                                                    <span>Copy</span>
                                                </button>
                                            </div>
                                        </div>

                                        <div className="space-y-1">
                                            <label htmlFor="cred-gads-key" className="text-[10px] font-black uppercase tracking-widest text-slate-400 flex items-center gap-1.5">
                                                <KeyRound size={11} />
                                                <span>Unique Google Key (google_key)</span>
                                            </label>
                                            <div className="flex flex-wrap sm:flex-nowrap items-center gap-2">
                                                <input
                                                    id="cred-gads-key"
                                                    type={showGadsKey ? 'text' : 'password'}
                                                    readOnly
                                                    value={gadsConfig.loading ? 'Loading...' : (gadsConfig.googleKey || '')}
                                                    placeholder={gadsConfig.loading ? 'Generating secure key...' : 'No key generated'}
                                                    className="flex-1 min-w-[180px] min-h-[40px] bg-[#111318] border border-[#2D333B] rounded-xl px-3.5 py-2 text-xs font-mono text-emerald-300 focus:outline-none"
                                                />
                                                <button
                                                    type="button"
                                                    onClick={() => setShowGadsKey((prev) => !prev)}
                                                    title={showGadsKey ? 'Hide Google Key' : 'Show Google Key'}
                                                    className="min-h-[40px] px-3 rounded-xl bg-[#111318] border border-[#2D333B] hover:border-[#8B5CF6] text-xs font-bold text-slate-200 flex items-center gap-1 shrink-0"
                                                >
                                                    {showGadsKey ? <EyeOff size={13} /> : <Eye size={13} />}
                                                    <span>{showGadsKey ? 'Hide' : 'Show'}</span>
                                                </button>
                                                <button
                                                    type="button"
                                                    disabled={!gadsConfig.googleKey || gadsConfig.loading}
                                                    onClick={() => {
                                                        if (!gadsConfig.googleKey) return;
                                                        navigator.clipboard?.writeText(gadsConfig.googleKey);
                                                        toast.success('Google Key copied.');
                                                    }}
                                                    className="min-h-[40px] px-3.5 rounded-xl bg-[#111318] border border-[#2D333B] hover:border-[#8B5CF6] text-xs font-bold text-slate-200 flex items-center gap-1.5 shrink-0 disabled:opacity-50"
                                                >
                                                    <Copy size={13} />
                                                    <span>Copy</span>
                                                </button>
                                                <button
                                                    type="button"
                                                    disabled={gadsConfig.loading || gadsConfig.regenerating}
                                                    onClick={async () => {
                                                        const confirmed = window.confirm(
                                                            'Regenerating the Google Key will immediately invalidate the previous key. You must update the Key field inside your Google Ads Lead Form webhook settings after regenerating. Continue?'
                                                        );
                                                        if (!confirmed) return;
                                                        setGadsConfig((prev) => ({ ...prev, regenerating: true }));
                                                        try {
                                                            const next = await regenerateGoogleAdsWebhookKey(targetCustomerId);
                                                            if (next) {
                                                                setGadsConfig({
                                                                    webhookUrl: next.webhookUrl || gadsConfig.webhookUrl,
                                                                    googleKey: next.googleKey || '',
                                                                    loading: false,
                                                                    regenerating: false,
                                                                });
                                                                if (next.googleKey) {
                                                                    navigator.clipboard?.writeText(next.googleKey);
                                                                }
                                                                toast.warning('Google Key regenerated & copied. Update your Google Ads Lead Form webhook settings immediately.');
                                                            }
                                                        } catch (err) {
                                                            setGadsConfig((prev) => ({ ...prev, regenerating: false }));
                                                            toast.error(err?.message || 'Failed to regenerate Google Ads key.');
                                                        }
                                                    }}
                                                    className="min-h-[40px] px-3 rounded-xl bg-amber-500/15 border border-amber-500/30 hover:bg-amber-500/25 text-xs font-bold text-amber-300 shrink-0 disabled:opacity-50"
                                                >
                                                    {gadsConfig.regenerating ? 'Regenerating...' : 'Regenerate Key'}
                                                </button>
                                            </div>
                                            <p className="text-[11px] text-amber-300/90 flex items-center gap-1 pt-0.5">
                                                <AlertCircle size={12} className="shrink-0" />
                                                <span>Regenerating the key invalidates the old key — update your Google Ads Lead Form webhook settings if you regenerate it.</span>
                                            </p>
                                        </div>
                                    </div>
                                )}

                                {activeSource.id === 'meta_ads' && (
                                    <div className="space-y-3">
                                        <div className="p-3 rounded-xl bg-blue-500/10 border border-blue-500/20 text-xs text-slate-200 space-y-1">
                                            <p className="font-bold text-blue-200">
                                                Facebook &amp; Instagram Lead Ads (Meta OAuth)
                                            </p>
                                            <p className="text-[11px] text-slate-300">
                                                Authorize your Facebook Page via the Central Meta App. Your Page token is encrypted (AES-256-GCM) and linked Instagram Business account &amp; Lead Forms are discovered automatically.
                                            </p>
                                        </div>

                                        {activeSource.metadata?.pageName && (
                                            <div className="p-3 rounded-xl bg-[#111318] border border-emerald-500/20 text-xs space-y-1.5">
                                                <div className="flex flex-wrap items-center justify-between gap-2">
                                                    <span className="font-bold text-white">
                                                        Connected Page: {activeSource.metadata.pageName} ({activeSource.externalAccountId || activeSource.metadata.pageId})
                                                    </span>
                                                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase ${activeSource.metadata.webhookSubscribed ? 'bg-emerald-500/15 text-emerald-300' : 'bg-amber-500/15 text-amber-300'}`}>
                                                        {activeSource.metadata.webhookSubscribed ? 'Leadgen Webhook Active' : 'Webhook Pending'}
                                                    </span>
                                                </div>
                                                {activeSource.metadata.instagramUsername && (
                                                    <p className="text-pink-300 font-semibold">
                                                        Linked Instagram: @{activeSource.metadata.instagramUsername}
                                                    </p>
                                                )}
                                                {Array.isArray(activeSource.metadata.leadForms) && activeSource.metadata.leadForms.length > 0 && (
                                                    <div className="pt-1 border-t border-white/10">
                                                        <p className="text-[10px] font-black uppercase tracking-wider text-slate-400 mb-1">
                                                            Discovered Lead Forms ({activeSource.metadata.leadForms.length})
                                                        </p>
                                                        <div className="flex flex-wrap gap-1.5">
                                                            {activeSource.metadata.leadForms.slice(0, 6).map((f) => (
                                                                <span key={f.id} className="px-2 py-0.5 rounded bg-white/5 border border-white/10 text-[10px] text-slate-200">
                                                                    {f.name}
                                                                </span>
                                                            ))}
                                                        </div>
                                                    </div>
                                                )}
                                            </div>
                                        )}

                                        {discoveredMetaPages.length > 0 && (
                                            <div className="p-3 rounded-xl bg-[#111318] border border-indigo-500/30 space-y-2.5">
                                                <label htmlFor="select-meta-page" className="text-[10px] font-black uppercase tracking-widest text-slate-400 block">
                                                    Select Facebook Page
                                                </label>
                                                <select
                                                    id="select-meta-page"
                                                    value={selectedMetaPageId}
                                                    onChange={(e) => setSelectedMetaPageId(e.target.value)}
                                                    className="w-full min-h-[40px] bg-[#1C1F26] border border-[#2D333B] rounded-xl px-3 py-2 text-xs text-white"
                                                >
                                                    {discoveredMetaPages.map((p) => (
                                                        <option key={p.id} value={p.id}>
                                                            {p.name}{p.instagramBusinessAccount?.username ? ` (@${p.instagramBusinessAccount.username})` : ''}
                                                        </option>
                                                    ))}
                                                </select>
                                                <div className="flex flex-wrap items-center gap-2">
                                                    <button
                                                        type="button"
                                                        disabled={isMetaConnecting || !selectedMetaPageId}
                                                        onClick={handleSaveConnectedMetaPage}
                                                        className="min-h-[38px] px-4 rounded-xl bg-emerald-500 hover:bg-emerald-600 disabled:opacity-60 text-xs font-bold text-white transition-colors"
                                                    >
                                                        {isMetaConnecting ? 'Connecting...' : 'Connect Selected Page'}
                                                    </button>
                                                    <button
                                                        type="button"
                                                        disabled={isMetaConnecting}
                                                        onClick={() => {
                                                            setDiscoveredMetaPages([]);
                                                            setMetaOAuthToken('');
                                                            setSelectedMetaPageId('');
                                                        }}
                                                        className="min-h-[38px] px-3.5 rounded-xl bg-[#1C1F26] border border-[#2D333B] hover:border-slate-500 text-xs font-bold text-slate-300 transition-colors"
                                                    >
                                                        Cancel
                                                    </button>
                                                </div>
                                            </div>
                                        )}

                                        <div className="flex flex-wrap items-center gap-2">
                                            <button
                                                type="button"
                                                disabled={isMetaConnecting}
                                                onClick={handleConnectMetaPages}
                                                className="min-h-[40px] px-4 py-2 rounded-xl bg-[#1877F2] hover:bg-[#166FE5] disabled:opacity-60 text-xs font-bold text-white flex items-center gap-2 transition-colors"
                                            >
                                                <FaFacebook size={14} />
                                                <span>
                                                    {isMetaConnecting
                                                        ? 'Connecting...'
                                                        : activeSource.metadata?.pageName
                                                            ? 'Reconnect with Meta'
                                                            : 'Connect with Meta'}
                                                </span>
                                            </button>
                                            {(activeSource.connected || activeSource.metadata?.pageName) && (
                                                <button
                                                    type="button"
                                                    disabled={isMetaConnecting}
                                                    onClick={handleDisconnectMetaPage}
                                                    className="min-h-[40px] px-3.5 py-2 rounded-xl bg-rose-500/15 border border-rose-500/30 hover:bg-rose-500/25 disabled:opacity-60 text-xs font-bold text-rose-300 transition-colors"
                                                >
                                                    Disconnect
                                                </button>
                                            )}
                                        </div>
                                    </div>
                                )}
                            </div>
                        ) : (
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
                                {Object.entries(configDraft).map(([key, val]) => (
                                    <div key={key} className="space-y-1 min-w-0">
                                        <label htmlFor={`cfg-${key}`} className="text-[10px] font-black uppercase tracking-widest text-slate-400 block">
                                            {CONFIG_LABELS[key] || key}
                                        </label>
                                        <input
                                            id={`cfg-${key}`}
                                            type="text"
                                            value={val || ''}
                                            onChange={(e) =>
                                                setConfigDraft((prev) => ({ ...prev, [key]: e.target.value }))
                                            }
                                            className="w-full min-h-[40px] bg-[#111318] border border-[#2D333B] rounded-xl px-3.5 py-2 text-xs font-semibold text-white focus:outline-none focus:border-[#8B5CF6]"
                                        />
                                    </div>
                                ))}
                            </div>
                        )}

                        {/* Field Mapping */}
                        <div className="space-y-2.5 sm:space-y-3 pt-2 border-t border-[#2D333B]">
                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                                <h3 className="text-xs font-black uppercase tracking-widest text-white">
                                    Lead Field Mapping
                                </h3>
                                <span className="text-[11px] text-slate-400">Source Payload Key → CRM Field</span>
                            </div>
                            <div ref={mappingContainerRef} className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 sm:gap-3">
                                {Object.entries(mappingDraft).map(([sourceField, crmField]) => {
                                    const isOpen = openMappingField === sourceField;
                                    const selectedLabel = CRM_TARGET_FIELDS.find((tf) => tf.value === crmField)?.label || crmField;
                                    return (
                                        <div
                                            key={sourceField}
                                            className={`relative p-2.5 sm:p-3 rounded-xl bg-[#111318] border border-[#2D333B] space-y-1.5 min-w-0 ${isOpen ? 'z-30' : ''}`}
                                        >
                                            <p className="text-[11px] font-mono text-indigo-300 break-words">{sourceField}</p>
                                            <button
                                                type="button"
                                                aria-label={`Map ${sourceField}`}
                                                aria-haspopup="listbox"
                                                aria-expanded={isOpen}
                                                onClick={() => setOpenMappingField((prev) => (prev === sourceField ? null : sourceField))}
                                                className="w-full min-h-[38px] bg-[#16181D] border border-[#2D333B] rounded-lg px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-[#8B5CF6] flex items-center justify-between gap-2 text-left"
                                            >
                                                <span className="truncate min-w-0 flex-1">{selectedLabel}</span>
                                                <ChevronDown size={14} className={`shrink-0 transition-transform ${isOpen ? 'rotate-180' : ''}`} />
                                            </button>
                                            {isOpen && (
                                                <div
                                                    role="listbox"
                                                    className="absolute left-0 right-0 top-full mt-1 z-50 border border-slate-200 rounded-xl shadow-2xl p-1.5 text-xs space-y-0.5 max-h-60 overflow-y-auto"
                                                    style={{ backgroundColor: '#ffffff', background: '#ffffff' }}
                                                >
                                                    {CRM_TARGET_FIELDS.map((tf) => (
                                                        <button
                                                            key={tf.value}
                                                            type="button"
                                                            role="option"
                                                            aria-selected={crmField === tf.value}
                                                            onClick={() => {
                                                                setMappingDraft((prev) => ({
                                                                    ...prev,
                                                                    [sourceField]: tf.value,
                                                                }));
                                                                setOpenMappingField(null);
                                                            }}
                                                            className={`w-full text-left px-2.5 py-2 rounded-lg transition-colors whitespace-normal break-words leading-snug ${
                                                                crmField === tf.value
                                                                    ? 'bg-blue-600 text-white font-semibold'
                                                                    : 'text-slate-700 hover:bg-slate-100'
                                                            }`}
                                                        >
                                                            {tf.label}
                                                        </button>
                                                    ))}
                                                </div>
                                            )}
                                        </div>
                                    );
                                })}
                            </div>
                        </div>

                        <div className="flex flex-col sm:flex-row sm:justify-end pt-2">
                            <button
                                type="submit"
                                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 min-h-[44px] sm:min-h-[42px] px-5 py-2.5 sm:py-2 rounded-xl bg-[#8B5CF6] hover:bg-[#7C3AED] text-xs font-black uppercase tracking-widest text-white transition-colors"
                            >
                                <Save size={15} />
                                <span>Save {activeSource.name} Config</span>
                            </button>
                        </div>
                    </form>

                    {/* Right Column: New-Lead Automation Handoff Configuration */}
                    <div className="xl:col-span-5 space-y-4 sm:space-y-6 min-w-0">
                        {/* Client-facing incoming lead simulator & duplicate sample button commented out per client scope cleanup:
                        <form
                            onSubmit={handleSimulateIncoming}
                            className="bg-[#1C1F26] border border-[#2D333B] rounded-[20px] p-5 sm:p-6 space-y-4"
                        >
                            ...
                        </form>
                        */}

                        {/* New-Lead Automation Handoff Configuration */}
                        <div className="bg-[#16181D] border border-[#2D333B] rounded-2xl sm:rounded-[20px] p-3.5 sm:p-6 space-y-4">
                            <div className="flex items-start justify-between gap-3">
                                <div className="flex items-start gap-2.5 sm:gap-3 min-w-0 flex-1">
                                    <div className="h-9 w-9 rounded-xl bg-indigo-500/15 text-indigo-300 border border-indigo-500/25 flex items-center justify-center shrink-0 mt-0.5">
                                        <Bot size={18} />
                                    </div>
                                    <div className="min-w-0 flex-1">
                                        <h3 className="text-sm font-bold text-white leading-snug">New-Lead Automation Handoff</h3>
                                        <p className="text-[11px] text-slate-400 leading-snug mt-0.5">
                                            Automatic follow-up and agent assignment on incoming lead capture
                                        </p>
                                    </div>
                                </div>
                                <button
                                    type="button"
                                    role="switch"
                                    aria-checked={Boolean(leadAutomationConfig?.enabled)}
                                    aria-label="Toggle new-lead automation trigger"
                                    onClick={() => {
                                        updateLeadAutomationConfig(
                                            { enabled: !leadAutomationConfig?.enabled },
                                            targetCustomerId
                                        );
                                        toast.success('New-lead automation handoff setting updated.');
                                    }}
                                    className={`w-11 h-6 rounded-full transition-colors relative shrink-0 mt-0.5 ${
                                        leadAutomationConfig?.enabled ? 'bg-[#8B5CF6]' : 'bg-[#2D333B]'
                                    }`}
                                >
                                    <div
                                        className={`absolute top-[2px] h-5 w-5 bg-white rounded-full transition-all shadow-sm ${
                                            leadAutomationConfig?.enabled ? 'left-[22px]' : 'left-[2px]'
                                        }`}
                                    />
                                </button>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                <div>
                                    <label className="text-[10px] font-black uppercase tracking-widest text-slate-400 block mb-1">
                                        Trigger Rule
                                    </label>
                                    <select
                                        aria-label="Automation trigger rule"
                                        value={leadAutomationConfig?.triggerEvent || 'On New Lead Arrival'}
                                        onChange={(e) =>
                                            updateLeadAutomationConfig(
                                                { triggerEvent: e.target.value },
                                                targetCustomerId
                                            )
                                        }
                                        className="w-full min-h-[38px] bg-[#111318] border border-[#2D333B] rounded-xl px-3 py-1.5 text-xs text-white"
                                    >
                                        <option value="On New Lead Arrival">On New Lead Arrival</option>
                                        <option value="Qualified Leads Only">Qualified Leads Only</option>
                                        <option value="Ad Sources Only">Meta & Google Ads Only</option>
                                    </select>
                                </div>
                                <div>
                                    <label className="text-[10px] font-black uppercase tracking-widest text-slate-400 block mb-1">
                                        Default Auto-Assignee
                                    </label>
                                    <select
                                        aria-label="Automation default assignee"
                                        value={leadAutomationConfig?.defaultAssigneeId || ''}
                                        onChange={(e) =>
                                            updateLeadAutomationConfig(
                                                { defaultAssigneeId: e.target.value },
                                                targetCustomerId
                                            )
                                        }
                                        className="w-full min-h-[38px] bg-[#111318] border border-[#2D333B] rounded-xl px-3 py-1.5 text-xs text-white"
                                    >
                                        <option value="">Unassigned Queue</option>
                                        {assignees.map((u) => (
                                            <option key={u.id} value={u.id}>
                                                {u.name}
                                            </option>
                                        ))}
                                    </select>
                                </div>
                            </div>

                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pt-2 border-t border-[#2D333B]">
                                <span className="text-[11px] text-slate-400 flex items-center gap-1.5">
                                    <Zap size={12} className="text-amber-400 shrink-0" />
                                    E.164 normalization, consent logging &amp; deduplication active
                                </span>
                                <Link
                                    to={`/${rolePath}/sales-agent`}
                                    className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#1C1F26] border border-[#2D333B] hover:border-[#8B5CF6] text-xs font-bold text-indigo-300 transition-colors shrink-0"
                                >
                                    <span>Open Sales Agent UI</span>
                                    <ArrowUpRight size={13} />
                                </Link>
                            </div>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};

export default LeadSourceHub;
