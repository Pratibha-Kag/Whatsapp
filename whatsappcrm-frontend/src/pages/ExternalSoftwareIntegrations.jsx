import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
    Stethoscope,
    Calculator,
    Package,
    CalendarClock,
    GraduationCap,
    Settings2,
    RefreshCw,
    Play,
    CheckCircle2,
    AlertCircle,
    Search,
    RotateCcw,
    Building2,
    Users,
    Calendar,
    ChevronLeft,
    ChevronRight,
    CreditCard,
    Loader2,
    Key,
    Webhook,
    Clock,
    ArrowRightLeft,
    Database,
    ShieldCheck,
    Copy,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import useAppStore, { getRolePath, normalizeRoleKey } from '../store/useStore';
import { apiRequest, isApiAuthEnabled } from '../services/api';
import { buildDefaultIntegrationsForCustomer } from '../mock/mockData';
import { toast } from '../components/ui/Toast';
import ExternalConfigModal from '../components/integrations/ExternalConfigModal';
import IntegrationLicensesPanel from '../components/integrations/IntegrationLicensesPanel';
import ExternalDataDashboard from '../components/integrations/ExternalDataDashboard';

const SOFTWARE_ICONS = {
    clinic: { icon: Stethoscope, style: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/25' },
    accounting: { icon: Calculator, style: 'bg-indigo-500/15 text-indigo-300 border-indigo-500/25' },
    erp: { icon: Package, style: 'bg-amber-500/15 text-amber-300 border-amber-500/25' },
    booking: { icon: CalendarClock, style: 'bg-blue-500/15 text-blue-400 border-blue-500/25' },
    lms: { icon: GraduationCap, style: 'bg-purple-500/15 text-purple-300 border-purple-500/25' },
};

const LOG_STATUS_STYLES = {
    Success: 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20',
    Failed: 'bg-rose-500/10 text-rose-400 border-rose-500/20',
};

const MONTH_NAMES = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December',
];
const WEEKDAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];

const formatDisplayDate = (iso) => {
    if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return '';
    const [y, m, d] = iso.split('-');
    return `${d}-${m}-${y}`;
};

const toIsoDate = (dateObj) => {
    const y = dateObj.getFullYear();
    const m = String(dateObj.getMonth() + 1).padStart(2, '0');
    const d = String(dateObj.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
};

const ResponsiveDatePicker = ({ value, onChange, ariaLabel }) => {
    const [open, setOpen] = useState(false);
    const triggerRef = useRef(null);
    const popupRef = useRef(null);
    const [pos, setPos] = useState({ top: 0, left: 12, width: 280 });

    const initialDate = useMemo(() => {
        if (value && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
            const [y, m, d] = value.split('-').map(Number);
            return new Date(y, m - 1, d);
        }
        return new Date();
    }, [value]);

    const [viewYear, setViewYear] = useState(initialDate.getFullYear());
    const [viewMonth, setViewMonth] = useState(initialDate.getMonth());

    useEffect(() => {
        if (open) {
            setViewYear(initialDate.getFullYear());
            setViewMonth(initialDate.getMonth());
        }
    }, [open, initialDate]);

    useEffect(() => {
        if (!open) return;

        const updatePosition = () => {
            if (!triggerRef.current) return;
            const rect = triggerRef.current.getBoundingClientRect();
            const vw = window.innerWidth;
            const vh = window.innerHeight;
            const popupWidth = Math.min(288, vw - 24);
            const popupHeight = popupRef.current?.offsetHeight || 320;

            const left = Math.max(12, Math.min(rect.left, vw - popupWidth - 12));
            const spaceBelow = vh - rect.bottom - 12;
            const spaceAbove = rect.top - 12;

            let top = rect.bottom + 6;
            if (spaceBelow < popupHeight && spaceAbove >= popupHeight) {
                top = rect.top - popupHeight - 6;
            } else if (spaceBelow < popupHeight) {
                top = Math.max(12, vh - popupHeight - 12);
            }

            setPos({ top, left, width: popupWidth });
        };

        updatePosition();
        const raf = requestAnimationFrame(updatePosition);

        const handleOutside = (e) => {
            if (
                triggerRef.current?.contains(e.target) ||
                popupRef.current?.contains(e.target)
            ) {
                return;
            }
            setOpen(false);
        };
        const handleKey = (e) => {
            if (e.key === 'Escape') setOpen(false);
        };

        window.addEventListener('resize', updatePosition);
        window.addEventListener('scroll', updatePosition, true);
        document.addEventListener('mousedown', handleOutside);
        document.addEventListener('touchstart', handleOutside);
        document.addEventListener('keydown', handleKey);

        return () => {
            cancelAnimationFrame(raf);
            window.removeEventListener('resize', updatePosition);
            window.removeEventListener('scroll', updatePosition, true);
            document.removeEventListener('mousedown', handleOutside);
            document.removeEventListener('touchstart', handleOutside);
            document.removeEventListener('keydown', handleKey);
        };
    }, [open]);

    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
    const firstWeekday = new Date(viewYear, viewMonth, 1).getDay();
    const todayIso = toIsoDate(new Date());

    const handlePrevMonth = () => {
        if (viewMonth === 0) {
            setViewMonth(11);
            setViewYear((y) => y - 1);
        } else {
            setViewMonth((m) => m - 1);
        }
    };

    const handleNextMonth = () => {
        if (viewMonth === 11) {
            setViewMonth(0);
            setViewYear((y) => y + 1);
        } else {
            setViewMonth((m) => m + 1);
        }
    };

    const cells = [];
    for (let i = 0; i < firstWeekday; i++) {
        cells.push(null);
    }
    for (let d = 1; d <= daysInMonth; d++) {
        cells.push(d);
    }

    return (
        <>
            <button
                ref={triggerRef}
                type="button"
                aria-label={ariaLabel}
                aria-haspopup="dialog"
                aria-expanded={open}
                onClick={() => setOpen((prev) => !prev)}
                className={`w-full min-w-0 min-h-[38px] bg-[#111318] border rounded-xl px-2 py-1.5 text-[11px] sm:text-xs flex items-center justify-between gap-1 text-left transition-colors focus:outline-none ${
                    open ? 'border-[#8B5CF6]' : 'border-[#2D333B] hover:border-slate-600'
                }`}
            >
                <span className={`truncate tabular-nums ${value ? 'text-slate-200 font-medium' : 'text-slate-400'}`}>
                    {value ? formatDisplayDate(value) : 'dd-mm-yyyy'}
                </span>
                <Calendar size={13} className="text-slate-400 shrink-0" />
            </button>

            {open &&
                createPortal(
                    <div
                        ref={popupRef}
                        role="dialog"
                        aria-label={`${ariaLabel} calendar`}
                        style={{ top: `${pos.top}px`, left: `${pos.left}px`, width: `${pos.width}px` }}
                        className="glassmorphism-admin-root fixed z-[9999]"
                    >
                        <div className="glass-modal-dialog bg-[#16181D] border border-[#2D333B] rounded-2xl shadow-2xl p-3 space-y-2.5 text-xs">
                        {/* Month Navigation */}
                        <div className="flex items-center justify-between gap-2">
                            <button
                                type="button"
                                aria-label="Previous month"
                                onClick={handlePrevMonth}
                                className="min-w-[34px] min-h-[34px] flex items-center justify-center rounded-lg bg-[#111318] border border-[#2D333B] text-slate-300 hover:border-[#8B5CF6]"
                            >
                                <ChevronLeft size={15} />
                            </button>
                            <span className="text-xs font-bold text-slate-200">
                                {MONTH_NAMES[viewMonth]} {viewYear}
                            </span>
                            <button
                                type="button"
                                aria-label="Next month"
                                onClick={handleNextMonth}
                                className="min-w-[34px] min-h-[34px] flex items-center justify-center rounded-lg bg-[#111318] border border-[#2D333B] text-slate-300 hover:border-[#8B5CF6]"
                            >
                                <ChevronRight size={15} />
                            </button>
                        </div>

                        {/* Weekday Headers */}
                        <div className="grid grid-cols-7 gap-1 text-center">
                            {WEEKDAYS.map((wd) => (
                                <span key={wd} className="text-[10px] font-bold uppercase text-slate-400 py-1">
                                    {wd}
                                </span>
                            ))}
                        </div>

                        {/* Day Grid */}
                        <div className="grid grid-cols-7 gap-1">
                            {cells.map((day, idx) => {
                                if (!day) return <span key={`empty-${idx}`} />;
                                const iso = `${viewYear}-${String(viewMonth + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
                                const isSelected = value === iso;
                                const isToday = todayIso === iso;
                                return (
                                    <button
                                        key={iso}
                                        type="button"
                                        onClick={() => {
                                            onChange(iso);
                                            setOpen(false);
                                        }}
                                        className={`min-h-[34px] w-full rounded-lg text-xs font-semibold flex items-center justify-center transition-colors ${
                                            isSelected
                                                ? 'bg-[#8B5CF6] text-white font-bold'
                                                : isToday
                                                ? 'bg-[#111318] border border-[#8B5CF6] text-slate-200'
                                                : 'text-slate-200 hover:bg-[#1C1F26]'
                                        }`}
                                    >
                                        {day}
                                    </button>
                                );
                            })}
                        </div>

                        {/* Clear / Today Footer */}
                        <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#2D333B]/70">
                            <button
                                type="button"
                                onClick={() => {
                                    onChange('');
                                    setOpen(false);
                                }}
                                className="min-h-[34px] px-3 py-1 rounded-lg bg-[#111318] border border-[#2D333B] text-xs font-bold text-slate-300 hover:border-slate-500"
                            >
                                Clear
                            </button>
                            <button
                                type="button"
                                onClick={() => {
                                    onChange(todayIso);
                                    setOpen(false);
                                }}
                                className="min-h-[34px] px-3 py-1 rounded-lg bg-[#8B5CF6] text-xs font-bold text-white"
                            >
                                Today
                            </button>
                        </div>
                        </div>
                    </div>,
                    document.body
                )}
        </>
    );
};

const ExternalSoftwareIntegrations = () => {
    const {
        role,
        selectedAccount,
        customers,
        externalIntegrationsByCustomer,
        fetchExternalIntegrations,
        externalSyncLogs,
        externalSyncPreview,
        updateExternalIntegration,
        toggleExternalIntegration,
        testExternalIntegrationConnection,
        runExternalSoftwareSync,
        retryFailedSyncLog,
    } = useAppStore();

    const roleKey = normalizeRoleKey(role);
    const isSuperAdmin = roleKey === 'SUPER_ADMIN';
    const isCustomerAdmin = roleKey === 'ADMIN' || roleKey === 'CUSTOMER_ADMIN';
    const canView = isSuperAdmin || isCustomerAdmin;
    const rolePath = getRolePath(role);

    const defaultCustomerId =
        selectedAccount?.id && selectedAccount.id !== 'platform'
            ? selectedAccount.id
            : customers[0]?.id || 'cust-001';

    const [selectedCustomerId, setSelectedCustomerId] = useState(defaultCustomerId);
    const activeCustomerId = isCustomerAdmin ? defaultCustomerId : selectedCustomerId;
    const activeCustomer =
        customers.find((c) => c.id === activeCustomerId) || customers[0];

    const [configModalTarget, setConfigModalTarget] = useState(null);
    const [syncingSoftwareId, setSyncingSoftwareId] = useState(null);
    const [syncProgress, setSyncProgress] = useState(0);
    const [simulateSyncError, setSimulateSyncError] = useState(false);

    useEffect(() => {
        fetchExternalIntegrations(activeCustomerId).catch((err) => {
            toast.error(err?.message || 'Failed to load external integrations');
        });
    }, [fetchExternalIntegrations, activeCustomerId]);
    const [lastSyncBanner, setLastSyncBanner] = useState(null);

    // F2 Spec: REST API, Webhooks & Live Inbound Ingestion States
    const apiMode = isApiAuthEnabled();
    const [apiKey, setApiKey] = useState(
        apiMode ? '' : `sk_live_${activeCustomerId}_${Math.random().toString(36).substring(2, 10)}`
    );
    const [workspaceKeys, setWorkspaceKeys] = useState([]);
    const [workspaceLicense, setWorkspaceLicense] = useState(null);
    const [loadingLicense, setLoadingLicense] = useState(false);
    const [licenseError, setLicenseError] = useState(null);
    const [confirmKeyAction, setConfirmKeyAction] = useState(null); // { type: 'revoke' | 'regenerate', key }
    const [keyActionLoading, setKeyActionLoading] = useState(false);
    const [apiKeysError, setApiKeysError] = useState(null);
    const [ingestEndpointUrl, setIngestEndpointUrl] = useState(`${(import.meta.env.VITE_API_BASE_URL || 'http://localhost:4000/api/v1').replace(/\/+$/, '')}/ingest/events`);
    const [externalContactsUrlState, setExternalContactsUrlState] = useState('');
    const externalContactsEndpointUrl = externalContactsUrlState || ingestEndpointUrl.replace(/\/ingest\/events$/, '/external/contacts');
    const [apiLogs, setApiLogs] = useState([]);
    const [sampleEventTab, setSampleEventTab] = useState('contacts.push');
    const [isTestingInbound, setIsTestingInbound] = useState(false);
    const [isReconciling, setIsReconciling] = useState(false);
    const [isBackfilling, setIsBackfilling] = useState(false);
    const [writeBackEnabled, setWriteBackEnabled] = useState(true);

    const loadApiKeysAndLogs = async () => {
        if (!isApiAuthEnabled()) return;
        const hasSpecificTenant = activeCustomerId && activeCustomerId !== 'All' && activeCustomerId !== 'platform';
        if (isSuperAdmin && !hasSpecificTenant) {
            setWorkspaceLicense(null);
            setWorkspaceKeys([]);
            setApiLogs([]);
            setLicenseError(null);
            setApiKeysError(null);
            return;
        }
        const query = hasSpecificTenant
            ? `?customerId=${encodeURIComponent(activeCustomerId)}`
            : '';
        setLoadingLicense(true);
        setLicenseError(null);
        setApiKeysError(null);
        try {
            const [licenseRes, keysRes, logsRes] = await Promise.all([
                apiRequest(`/external-integrations/license${query}`).catch((err) => {
                    setLicenseError(err?.message || 'Failed to load license status');
                    return null;
                }),
                apiRequest(`/external-integrations/api-keys${query}`),
                apiRequest(`/external-integrations/logs${query}`),
            ]);
            if (licenseRes?.data) {
                setWorkspaceLicense(licenseRes.data);
            }
            const keysData = keysRes?.data;
            if (keysData?.ingestUrl) setIngestEndpointUrl(keysData.ingestUrl);
            if (keysData?.externalContactsUrl) setExternalContactsUrlState(keysData.externalContactsUrl);
            if (Array.isArray(keysData?.keys)) setWorkspaceKeys(keysData.keys);
            if (Array.isArray(logsRes?.data)) {
                setApiLogs(logsRes.data.map((l) => ({
                    id: l.id,
                    customerId: l.customerId,
                    softwareName: l.integration?.softwareName || 'External Software API',
                    action: l.action,
                    recordsProcessed: l.recordsProcessed,
                    successRecords: l.successRecords,
                    failedRecords: l.failedRecords,
                    status: l.status,
                    message: l.message,
                    date: String(l.createdAt || '').slice(0, 10),
                    timestamp: l.createdAt ? new Date(l.createdAt).toLocaleString() : '',
                })));
            }
        } catch (err) {
            setApiKeysError(err?.message || 'Failed to load workspace API keys and logs');
        } finally {
            setLoadingLicense(false);
        }
    };

    useEffect(() => {
        if (isApiAuthEnabled()) {
            setApiKey('');
        }
        loadApiKeysAndLogs();
    }, [activeCustomerId]);

    const [previewTab, setPreviewTab] = useState('customers'); // 'customers' | 'appointments' | 'payments'
    const [logSearch, setLogSearch] = useState('');
    const [logStatusFilter, setLogStatusFilter] = useState('All');
    const [logDateFrom, setLogDateFrom] = useState('');
    const [logDateTo, setLogDateTo] = useState('');

    const activeIntegrations = useMemo(() => {
        if (!activeCustomer) return [];
        if (apiMode) {
            return externalIntegrationsByCustomer[activeCustomer.id] || [];
        }
        return (
            externalIntegrationsByCustomer[activeCustomer.id] ||
            buildDefaultIntegrationsForCustomer(activeCustomer)
        );
    }, [externalIntegrationsByCustomer, activeCustomer, apiMode]);

    const customerSummaryRows = useMemo(() => {
        if (!isSuperAdmin) return [];
        return customers.map((c) => {
            const list = apiMode
                ? (externalIntegrationsByCustomer[c.id] || [])
                : (externalIntegrationsByCustomer[c.id] || buildDefaultIntegrationsForCustomer(c));
            const connected = list.filter((i) => i.connected && i.enabled).length;
            const totalSuccess = list.reduce((s, i) => s + (Number(i.successCount) || 0), 0);
            const totalFailed = list.reduce((s, i) => s + (Number(i.failedCount) || 0), 0);
            return { customer: c, connected, total: list.length, totalSuccess, totalFailed };
        });
    }, [isSuperAdmin, customers, externalIntegrationsByCustomer]);

    const scopedPreviewRecords = useMemo(() => {
        const list = externalSyncPreview?.[previewTab] || [];
        return list.filter((r) => r.customerId === activeCustomerId);
    }, [externalSyncPreview, previewTab, activeCustomerId]);

    const filteredLogs = useMemo(() => {
        const q = logSearch.trim().toLowerCase();
        const sourceLogs = isApiAuthEnabled() ? apiLogs : externalSyncLogs;
        return sourceLogs.filter((log) => {
            if (!isApiAuthEnabled() && (isCustomerAdmin || isSuperAdmin) && log.customerId !== activeCustomerId) return false;
            if (logStatusFilter !== 'All' && log.status !== logStatusFilter) return false;
            if (logDateFrom && log.date < logDateFrom) return false;
            if (logDateTo && log.date > logDateTo) return false;
            if (q) {
                return (
                    (log.id || '').toLowerCase().includes(q) ||
                    (log.softwareName || '').toLowerCase().includes(q) ||
                    (log.message || '').toLowerCase().includes(q) ||
                    (log.action || '').toLowerCase().includes(q)
                );
            }
            return true;
        });
    }, [apiLogs, externalSyncLogs, isCustomerAdmin, isSuperAdmin, activeCustomerId, logStatusFilter, logDateFrom, logDateTo, logSearch]);

    if (!canView) {
        return (
            <div className="flex-1 p-6 md:p-8 flex items-center justify-center bg-[#111318] min-h-full text-white">
                <div className="text-center p-8 bg-[#1C1F26] rounded-3xl border border-[#2D333B] max-w-md w-full">
                    <div className="w-16 h-16 bg-rose-500/10 text-rose-500 rounded-2xl flex items-center justify-center mx-auto mb-6">
                        <AlertCircle size={32} />
                    </div>
                    <h2 className="text-xl font-black text-white tracking-tight mb-2">Access Denied</h2>
                    <p className="text-sm font-medium text-slate-400">
                        External software integrations are restricted to Super Admin and Customer Admin accounts.
                    </p>
                </div>
            </div>
        );
    }

    const handleRotateApiKey = async () => {
        if (isApiAuthEnabled()) {
            try {
                const query = activeCustomerId && activeCustomerId !== 'All' && activeCustomerId !== 'platform'
                    ? `?customerId=${encodeURIComponent(activeCustomerId)}`
                    : '';
                const res = await apiRequest(`/external-integrations/api-keys${query}`, {
                    method: 'POST',
                    body: { name: `Workspace Key (${new Date().toLocaleDateString()})` },
                });
                if (res?.data?.apiKey) {
                    setApiKey(res.data.apiKey);
                    if (res.data.ingestUrl) setIngestEndpointUrl(res.data.ingestUrl);
                    await loadApiKeysAndLogs();
                    toast.success('New Workspace API Key generated! Copy and store it securely now.');
                }
            } catch (err) {
                toast.error(err?.message || 'Failed to generate workspace API key.');
            }
            return;
        }
        const newKey = `sk_live_${activeCustomerId}_${Math.random().toString(36).substring(2, 10)}`;
        setApiKey(newKey);
        toast.success('Scoped API Key rotated successfully. Old key invalidated within 60s.');
    };

    const handleRevokeApiKey = async (keyId) => {
        setKeyActionLoading(true);
        try {
            const query = activeCustomerId && activeCustomerId !== 'All' && activeCustomerId !== 'platform'
                ? `?customerId=${encodeURIComponent(activeCustomerId)}`
                : '';
            await apiRequest(`/external-integrations/api-keys/${keyId}${query}`, { method: 'DELETE' });
            setConfirmKeyAction(null);
            await loadApiKeysAndLogs();
            toast.info('API key revoked.');
        } catch (err) {
            toast.error(err?.message || 'Failed to revoke key.');
        } finally {
            setKeyActionLoading(false);
        }
    };

    const handleRegenerateApiKey = async (keyId) => {
        setKeyActionLoading(true);
        try {
            const query = activeCustomerId && activeCustomerId !== 'All' && activeCustomerId !== 'platform'
                ? `?customerId=${encodeURIComponent(activeCustomerId)}`
                : '';
            const res = await apiRequest(`/external-integrations/api-keys/${keyId}/regenerate${query}`, {
                method: 'POST',
            });
            setConfirmKeyAction(null);
            if (res?.data?.apiKey) {
                setApiKey(res.data.apiKey);
                if (res.data.ingestUrl) setIngestEndpointUrl(res.data.ingestUrl);
                await loadApiKeysAndLogs();
                toast.success('New API Key regenerated! Copy and store it securely now.');
            }
        } catch (err) {
            toast.error(err?.message || 'Failed to regenerate key.');
        } finally {
            setKeyActionLoading(false);
        }
    };

    const samplePayloads = {
        'lead.created': {
            externalEventId: 'evt_lead_1001',
            eventType: 'lead.created',
            data: { name: 'Rohan Sharma', phone: '+919876543210', email: 'rohan@example.com', label: 'Website Inquiry' },
        },
        'appointment.booked': {
            externalEventId: 'evt_appt_2001',
            eventType: 'appointment.booked',
            data: {
                name: 'Ananya Verma',
                phone: '+919811112222',
                externalAppointmentId: 'EXT-APPT-2001',
                appointmentType: 'Consultation',
                scheduledDate: new Date(Date.now() + 48 * 3600 * 1000).toISOString().slice(0, 10),
                scheduledTime: '14:30',
            },
        },
        'appointment.rescheduled': {
            externalEventId: 'evt_appt_2002',
            eventType: 'appointment.rescheduled',
            data: {
                name: 'Ananya Verma',
                phone: '+919811112222',
                externalAppointmentId: 'EXT-APPT-2001',
                scheduledDate: new Date(Date.now() + 96 * 3600 * 1000).toISOString().slice(0, 10),
                scheduledTime: '16:00',
            },
        },
        'appointment.cancelled': {
            externalEventId: 'evt_appt_2003',
            eventType: 'appointment.cancelled',
            data: {
                name: 'Ananya Verma',
                phone: '+919811112222',
                externalAppointmentId: 'EXT-APPT-2001',
            },
        },
        'payment.due': {
            externalEventId: 'evt_pay_3001',
            eventType: 'payment.due',
            data: {
                name: 'Ananya Verma',
                phone: '+919811112222',
                invoiceNumber: 'INV-2026-3001',
                totalAmount: 1500,
                currency: 'INR',
                dueDate: new Date(Date.now() + 72 * 3600 * 1000).toISOString().slice(0, 10),
            },
        },
        'contacts.push': {
            contacts: [
                { name: 'Rahul Sharma', phone: '+919876543210' },
                { name: 'Amit Verma', phone: '+919812345678' },
            ],
        },
        'payment.received': {
            externalEventId: 'evt_pay_3002',
            eventType: 'payment.received',
            data: {
                name: 'Ananya Verma',
                phone: '+919811112222',
                invoiceNumber: 'INV-2026-3001',
                amount: 1500,
                currency: 'INR',
            },
        },
    };

    const handleTestSampleInbound = async () => {
        if (!apiKey || !apiKey.startsWith('wcrm_live_')) {
            toast.warning('Click "Generate Key" first so we have an active wcrm_live_ key to test the endpoint.');
            return;
        }
        setIsTestingInbound(true);
        const isContactsPush = sampleEventTab === 'contacts.push';
        try {
            const payload = isContactsPush
                ? samplePayloads['contacts.push']
                : {
                    ...samplePayloads[sampleEventTab],
                    externalEventId: `${samplePayloads[sampleEventTab].externalEventId}_${Date.now()}`,
                };
            const targetUrl = isContactsPush ? externalContactsEndpointUrl : ingestEndpointUrl;
            const res = await fetch(targetUrl, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'x-api-key': apiKey },
                body: JSON.stringify(payload),
            });
            const data = await res.json();
            if (!res.ok || data?.success === false) {
                throw new Error(data?.error?.message || 'Inbound webhook test failed');
            }
            toast.success(isContactsPush ? 'Contacts pushed & logged!' : `Inbound ${sampleEventTab} event ingested & logged!`);
            await loadApiKeysAndLogs();
        } catch (err) {
            toast.error(err?.message || 'Inbound test failed');
        } finally {
            setIsTestingInbound(false);
        }
    };

    const handleRunReconciliation = async () => {
        setIsReconciling(true);
        await new Promise((r) => setTimeout(r, 600));
        setIsReconciling(false);
        toast.success('Nightly reconciliation completed. All external records reconciled with zero missed events.');
    };

    const handleRunBackfill = async () => {
        setIsBackfilling(true);
        await new Promise((r) => setTimeout(r, 700));
        setIsBackfilling(false);
        toast.success('Initial backfill completed. Historical records imported without sending WhatsApp messages.');
    };

    const handleTriggerSync = async (softwareId) => {
        setSyncingSoftwareId(softwareId);
        setSyncProgress(25);
        await new Promise((r) => setTimeout(r, 150));
        setSyncProgress(70);
        await new Promise((r) => setTimeout(r, 150));
        setSyncProgress(100);

        try {
            const res = await runExternalSoftwareSync(activeCustomerId, softwareId, simulateSyncError);
            if (res?.ok) {
                setLastSyncBanner({
                    softwareName: res.logEntry?.softwareName || 'External Software',
                    successRecords: res.batchSuccess,
                    failedRecords: res.batchFailed,
                    status: res.logEntry?.status || 'Success',
                });
                if (res.batchFailed > 0) {
                    toast.warning(`Partial sync: ${res.batchSuccess} synced, ${res.batchFailed} failed`);
                } else {
                    toast.success(`Synced ${res.batchSuccess} records from ${res.logEntry?.softwareName || 'External Software'}`);
                }
            } else {
                toast.error(res?.message || 'Sync failed.');
            }
        } catch (err) {
            toast.error(err?.message || 'Sync failed.');
        } finally {
            setSyncingSoftwareId(null);
        }
    };

    const handleRetry = (logId) => {
        const retried = retryFailedSyncLog(logId);
        if (retried) {
            toast.success(`${retried.id} replay succeeded. Idempotency key verified.`);
        }
    };

    const connectedCardsCount = activeIntegrations.filter((i) => i.connected && i.enabled).length;

    return (
        <div className="p-3 sm:p-6 md:p-8 space-y-4 sm:space-y-6 max-w-[1600px] mx-auto pb-12 sm:pb-20 text-white w-full min-w-0">
            <ExternalConfigModal
                isOpen={Boolean(configModalTarget)}
                integration={configModalTarget}
                customerName={activeCustomer?.companyName || 'Customer Workspace'}
                onClose={() => setConfigModalTarget(null)}
                onSave={async (softwareId, updates) => {
                    try {
                        await updateExternalIntegration(activeCustomerId, softwareId, updates);
                        toast.success(`${updates.softwareName} configuration saved.`);
                        setConfigModalTarget(null);
                    } catch (err) {
                        toast.error(err?.message || 'Failed to save configuration.');
                    }
                }}
                onTestConnection={async (softwareId, simulateFail) => {
                    const res = await testExternalIntegrationConnection(activeCustomerId, softwareId, simulateFail);
                    if (res.ok) toast.success(res.message || 'External connection succeeded.');
                    else toast.error(res.message || 'External connection failed.');
                    return res;
                }}
            />

            {/* Header */}
            <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-3 sm:gap-4">
                <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2 mb-1.5">
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#1C1F26] border border-[#2D333B] text-xs font-bold text-indigo-300 max-w-full break-words">
                            <Building2 size={13} className="shrink-0" />
                            <span>{activeCustomer?.workspaceCode}</span>
                        </span>
                        {/* Internal F2 badge hidden per scope cleanup:
                        <span className="px-2.5 py-1 rounded-lg bg-emerald-500/10 border border-emerald-500/20 text-[10px] font-black uppercase tracking-widest text-emerald-400">
                            F2: Connection With Your Own Software
                        </span>
                        */}
                    </div>
                    <h1 className="text-xl sm:text-[26px] md:text-[28px] font-bold text-white tracking-tight leading-tight break-words">
                        External Software &amp; REST Integration
                    </h1>
                    <p className="text-xs sm:text-[13px] font-bold text-slate-400 uppercase tracking-wide sm:tracking-widest leading-relaxed mt-1 break-words">
                        Common REST API, Webhooks, Reconciliation, Backfill &amp; Two-Way Write-Back
                    </p>
                </div>

                <div className="flex flex-wrap items-center gap-2.5 sm:gap-3 w-full lg:w-auto shrink-0">
                    {isSuperAdmin && (
                        <select
                            aria-label="Select customer for external integrations"
                            value={activeCustomerId}
                            onChange={(e) => {
                                setSelectedCustomerId(e.target.value);
                                setLastSyncBanner(null);
                            }}
                            className="w-full sm:w-auto max-w-full min-w-0 min-h-[42px] bg-[#1C1F26] border border-[#2D333B] rounded-xl px-3.5 py-2 text-xs font-bold text-white focus:outline-none focus:border-[#8B5CF6]"
                        >
                            {customers.map((c) => (
                                <option key={c.id} value={c.id}>
                                    {c.companyName} ({c.workspaceCode})
                                </option>
                            ))}
                        </select>
                    )}

                    {!isApiAuthEnabled() && (
                        <label className="w-full sm:w-auto inline-flex items-center gap-2.5 min-h-[42px] px-3.5 py-2 rounded-xl bg-[#1C1F26] border border-[#2D333B] text-xs text-slate-300 cursor-pointer">
                            <input
                                type="checkbox"
                                checked={simulateSyncError}
                                onChange={(e) => setSimulateSyncError(e.target.checked)}
                                className="accent-rose-500 shrink-0 h-4 w-4"
                            />
                            <span>Simulate Sync Error</span>
                        </label>
                    )}
                </div>
            </div>

            {/* ARCHITECTURE CONTROL PANEL: REST API, WEBHOOKS, RECONCILIATION & WRITE-BACK (Workspace Admin / Demo) */}
            {(!isSuperAdmin || !apiMode) && (
            <div className="bg-[#1C1F26] border border-[#2D333B] rounded-2xl sm:rounded-[20px] p-3.5 sm:p-5 space-y-3.5 sm:space-y-4 shadow-sm min-w-0">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 border-b border-[#2D333B]/70 pb-3">
                    <div className="flex items-start sm:items-center gap-2 min-w-0">
                        <Key size={18} className="text-[#0085F5] shrink-0 mt-0.5 sm:mt-0" />
                        <h2 className="text-sm font-bold text-white leading-snug break-words">Common REST API &amp; Inbound Webhooks Protocol</h2>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <span className="text-[11px] font-bold text-emerald-400 bg-emerald-500/10 px-2.5 py-0.5 rounded-md border border-emerald-500/20">
                            60s SLA Sync
                        </span>
                        <span className="text-[11px] font-bold text-sky-400 bg-sky-500/10 px-2.5 py-0.5 rounded-md border border-sky-500/20 break-words">
                            Timezone: Asia/Kolkata (UTC+05:30)
                        </span>
                    </div>
                </div>

                {/* License Status Card (API Mode) */}
                {apiMode && (
                    <div className="bg-[#111318] border border-[#2D333B] rounded-xl p-3.5 sm:p-4 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                                <ShieldCheck size={15} className="text-[#8B5CF6]" />
                                <span className="text-xs font-bold uppercase tracking-wider text-white">Integration License Status</span>
                            </div>
                            {loadingLicense ? (
                                <span className="text-[11px] text-slate-400 flex items-center gap-1.5">
                                    <Loader2 size={12} className="animate-spin" />
                                    Checking...
                                </span>
                            ) : (
                                <span className={`px-2 py-0.5 rounded-md border text-[10px] font-bold ${
                                    workspaceLicense?.isUsable
                                        ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/25'
                                        : workspaceLicense?.status === 'Revoked'
                                            ? 'bg-rose-500/10 text-rose-400 border-rose-500/25'
                                            : 'bg-amber-500/10 text-amber-400 border-amber-500/25'
                                }`}>
                                    {workspaceLicense?.assigned ? workspaceLicense.status : 'Not Assigned'}
                                </span>
                            )}
                        </div>

                        {licenseError ? (
                            <p className="text-xs text-rose-300">{licenseError}</p>
                        ) : workspaceLicense?.assigned ? (
                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                                <div>
                                    <span className="text-[10px] text-slate-500 uppercase block">Software</span>
                                    <span className="font-bold text-slate-200">{workspaceLicense.softwareName || 'External Software'}</span>
                                </div>
                                <div>
                                    <span className="text-[10px] text-slate-500 uppercase block">Assigned Date</span>
                                    <span className="font-bold text-slate-200">
                                        {workspaceLicense.createdAt ? new Date(workspaceLicense.createdAt).toLocaleDateString() : '—'}
                                    </span>
                                </div>
                                <div>
                                    <span className="text-[10px] text-slate-500 uppercase block">API Key Status</span>
                                    <span className="font-bold text-slate-200">
                                        {workspaceKeys.some((k) => !k.revokedAt) ? 'Active Key Issued' : 'No Active Key'}
                                    </span>
                                </div>
                            </div>
                        ) : null}

                        {!loadingLicense && !workspaceLicense?.isUsable && !licenseError && (
                            <div className="p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/25 text-xs text-amber-200 flex items-start gap-2">
                                <AlertCircle size={14} className="shrink-0 mt-0.5 text-amber-400" />
                                <span>
                                    An active external integration license from Super Admin is required before generating API keys or pushing contacts to <code className="text-amber-100">/api/v1/external/contacts</code>.
                                </span>
                            </div>
                        )}
                        {apiKeysError && (
                            <div className="p-2.5 rounded-lg bg-rose-500/10 border border-rose-500/25 text-xs text-rose-300">
                                {apiKeysError}
                            </div>
                        )}
                    </div>
                )}

                {/* One-time Newly Generated API Key Banner */}
                {apiMode && apiKey && (
                    <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-bold text-emerald-300">
                                New API Key Generated — Copy Now (Shown Once)
                            </span>
                            <button
                                type="button"
                                onClick={() => setApiKey('')}
                                className="text-[11px] font-bold text-slate-300 hover:text-white"
                            >
                                Dismiss
                            </button>
                        </div>
                        <p className="text-[11px] text-emerald-200/80">
                            Store this key securely in your external software. For security, it will not be shown again after you leave or dismiss this banner.
                        </p>
                        <div className="flex items-center gap-2 bg-[#111318] p-2.5 rounded-lg border border-emerald-500/30">
                            <code className="text-xs font-mono text-emerald-300 break-all flex-1">{apiKey}</code>
                            <button
                                type="button"
                                onClick={() => {
                                    navigator.clipboard.writeText(apiKey);
                                    toast.success('API Key copied to clipboard');
                                }}
                                className="px-2.5 py-1 rounded-lg bg-emerald-500/20 text-emerald-200 text-xs font-bold hover:bg-emerald-500/30 shrink-0"
                            >
                                Copy Key
                            </button>
                        </div>
                    </div>
                )}

                <div className={`grid grid-cols-1 md:grid-cols-2 ${apiMode ? '' : 'lg:grid-cols-4'} gap-3 sm:gap-4 min-w-0`}>
                    {/* Scoped API Key */}
                    <div className="bg-[#111318] p-3 sm:p-3.5 rounded-xl border border-[#2D333B] space-y-2 min-w-0">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">Workspace API Key</span>
                            <button
                                type="button"
                                disabled={apiMode && !workspaceLicense?.isUsable}
                                onClick={handleRotateApiKey}
                                className="text-[11px] font-bold text-[#0085F5] hover:underline shrink-0 py-0.5 disabled:opacity-40 disabled:no-underline"
                            >
                                {apiMode ? 'Generate Key' : 'Rotate Key'}
                            </button>
                        </div>
                        <div className="flex items-center justify-between gap-2 bg-[#1C1F26] p-2 sm:p-2.5 rounded-lg border border-[#2D333B] min-w-0">
                            <code className="text-xs text-indigo-300 font-mono break-all min-w-0 flex-1">
                                {apiKey || (workspaceKeys[0]?.keyPrefix ? `${workspaceKeys[0].keyPrefix}•••••••• (generate new key to reveal)` : 'Click "Generate Key" to issue wcrm_live_ key')}
                            </code>
                            <button
                                type="button"
                                disabled={!apiKey}
                                onClick={() => {
                                    if (!apiKey) return;
                                    navigator.clipboard.writeText(apiKey);
                                    toast.success('API Key copied to clipboard');
                                }}
                                className="min-w-[32px] min-h-[32px] flex items-center justify-center rounded-md text-slate-400 hover:text-white hover:bg-[#111318] shrink-0 transition-colors disabled:opacity-40"
                                title="Copy Key"
                                aria-label="Copy Key"
                            >
                                <Copy size={13} />
                            </button>
                        </div>
                        <p className="text-[10px] text-slate-500 leading-relaxed break-words">Idempotency header <code className="text-slate-400">X-Idempotency-Key</code> supported.</p>
                    </div>

                    {/* Signed Webhooks */}
                    <div className="bg-[#111318] p-3 sm:p-3.5 rounded-xl border border-[#2D333B] space-y-2 min-w-0">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">Inbound Endpoint</span>
                            <span className="text-[10px] font-bold text-emerald-400 bg-emerald-500/10 px-1.5 py-0.5 rounded shrink-0">POST JSON</span>
                        </div>
                        <div className="flex items-center justify-between gap-2 bg-[#1C1F26] p-2 sm:p-2.5 rounded-lg border border-[#2D333B] min-w-0">
                            <code className="text-[11px] text-slate-300 font-mono break-all min-w-0 flex-1">{ingestEndpointUrl}</code>
                            <button
                                type="button"
                                onClick={() => {
                                    navigator.clipboard.writeText(ingestEndpointUrl);
                                    toast.success('Endpoint URL copied');
                                }}
                                className="text-[10px] text-[#0085F5] font-bold shrink-0"
                            >
                                Copy
                            </button>
                        </div>
                        <p className="text-[10px] text-slate-400 leading-relaxed break-words">Header: <code className="text-indigo-300">x-api-key</code> • Duplicate <code className="text-indigo-300">externalEventId</code> auto-ignored</p>
                        <div className="pt-1 border-t border-[#2D333B]/70 space-y-1">
                            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">Contacts Push Endpoint (POST)</span>
                            <div className="flex items-center justify-between gap-2 bg-[#1C1F26] p-2 rounded-lg border border-[#2D333B] min-w-0">
                                <code className="text-[11px] text-emerald-300 font-mono break-all min-w-0 flex-1">{externalContactsEndpointUrl}</code>
                                <button
                                    type="button"
                                    onClick={() => {
                                        navigator.clipboard.writeText(externalContactsEndpointUrl);
                                        toast.success('Contacts Push URL copied');
                                    }}
                                    className="text-[10px] text-[#0085F5] font-bold shrink-0"
                                >
                                    Copy
                                </button>
                            </div>
                        </div>
                    </div>

                    {!apiMode && (
                        <>
                            {/* Reconciliation & Backfill (demo mode only) */}
                            <div className="bg-[#111318] p-3 sm:p-3.5 rounded-xl border border-[#2D333B] space-y-2 min-w-0 flex flex-col justify-between">
                                <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider block">Reconciliation &amp; Backfill</span>
                                <div className="grid grid-cols-2 gap-2 items-stretch">
                                    <button
                                        type="button"
                                        disabled={isReconciling}
                                        onClick={handleRunReconciliation}
                                        className="min-h-[38px] py-2 px-2.5 rounded-lg bg-sky-500/10 hover:bg-sky-500/20 border border-sky-500/30 text-xs font-bold text-sky-400 transition flex items-center justify-center gap-1.5"
                                    >
                                        <Clock size={12} className="shrink-0" />
                                        <span>{isReconciling ? 'Checking...' : 'Reconcile'}</span>
                                    </button>
                                    <button
                                        type="button"
                                        disabled={isBackfilling}
                                        onClick={handleRunBackfill}
                                        className="min-h-[38px] py-2 px-2.5 rounded-lg bg-indigo-500/10 hover:bg-indigo-500/20 border border-indigo-500/30 text-xs font-bold text-indigo-300 transition flex items-center justify-center gap-1.5"
                                    >
                                        <Database size={12} className="shrink-0" />
                                        <span>{isBackfilling ? 'Backfilling...' : 'Backfill'}</span>
                                    </button>
                                </div>
                                <p className="text-[10px] text-slate-500 leading-relaxed break-words">Nightly pull (02:00 AM) + backfill without sending.</p>
                            </div>

                            {/* Write-Back Status (demo mode only) */}
                            <div className="bg-[#111318] p-3 sm:p-3.5 rounded-xl border border-[#2D333B] space-y-2 min-w-0 flex flex-col justify-between">
                                <div className="flex items-center justify-between gap-2">
                                    <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">Reply Write-Back</span>
                                    <input
                                        type="checkbox"
                                        checked={writeBackEnabled}
                                        onChange={(e) => {
                                            setWriteBackEnabled(e.target.checked);
                                            toast.info(`Reply write-back ${e.target.checked ? 'enabled' : 'disabled'}`);
                                        }}
                                        className="accent-[#0085F5] h-4 w-4 cursor-pointer shrink-0"
                                    />
                                </div>
                                <div className="text-[11px] text-slate-300 leading-relaxed break-words">
                                    Delivery status &amp; customer replies (<strong className="text-emerald-400">Confirm</strong> / <strong className="text-amber-400">Reschedule</strong>) automatically posted back.
                                </div>
                                <p className="text-[10px] text-emerald-400 font-semibold">Two-way sync active</p>
                            </div>
                        </>
                    )}
                </div>

                {/* Sample API Payload Documentation & Workspace Keys List */}
                <div className="bg-[#111318] border border-[#2D333B] rounded-xl p-3.5 sm:p-4 space-y-3">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                        <div>
                            <h3 className="text-xs font-bold uppercase tracking-wider text-white">Client Software API Payload Docs &amp; Live Tester</h3>
                            <p className="text-[11px] text-slate-400 mt-0.5">Share the endpoint URL + API Key with the client to push Customer, Appointment, and Payment events.</p>
                        </div>
                        {isApiAuthEnabled() && (
                            <button
                                type="button"
                                disabled={isTestingInbound}
                                onClick={handleTestSampleInbound}
                                className="px-3.5 py-2 rounded-xl bg-[#8B5CF6] hover:bg-[#7C3AED] text-xs font-bold text-white transition disabled:opacity-50 shrink-0"
                            >
                                {isTestingInbound ? 'Sending...' : `Test ${sampleEventTab}`}
                            </button>
                        )}
                    </div>

                    <div className="flex flex-wrap gap-1.5">
                        {Object.keys(samplePayloads).map((evtKey) => (
                            <button
                                key={evtKey}
                                type="button"
                                onClick={() => setSampleEventTab(evtKey)}
                                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition ${
                                    sampleEventTab === evtKey
                                        ? 'bg-[#0085F5] text-white'
                                        : 'bg-[#1C1F26] text-slate-300 border border-[#2D333B] hover:text-white'
                                }`}
                            >
                                {evtKey}
                            </button>
                        ))}
                    </div>

                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                        <pre className="p-3 rounded-xl bg-[#16181D] border border-[#2D333B] text-[11px] text-emerald-300 font-mono overflow-x-auto">
{JSON.stringify(samplePayloads[sampleEventTab], null, 2)}
                        </pre>
                        <div className="space-y-2">
                            <pre className="p-3 rounded-xl bg-[#16181D] border border-[#2D333B] text-[11px] text-sky-300 font-mono overflow-x-auto">
{`curl -X POST "${sampleEventTab === 'contacts.push' ? externalContactsEndpointUrl : ingestEndpointUrl}" \\\n  -H "Content-Type: application/json" \\\n  -H "X-API-Key: ${apiKey || '<YOUR_WCRM_LIVE_API_KEY>'}" \\\n  -d '${JSON.stringify(samplePayloads[sampleEventTab])}'`}
                            </pre>
                            {isApiAuthEnabled() && workspaceKeys.length > 0 && (
                                <div className="p-2.5 rounded-xl bg-[#16181D] border border-[#2D333B] space-y-2">
                                    <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Issued Workspace Keys</p>
                                    {workspaceKeys.map((k) => (
                                        <div key={k.id} className="flex flex-wrap items-center justify-between text-[11px] gap-2 py-1 border-b border-[#2D333B]/50 last:border-b-0">
                                            <div className="min-w-0">
                                                <div className="font-mono text-slate-200 truncate">
                                                    {k.keyPrefix}••• <span className="font-sans text-slate-400">({k.name})</span>
                                                </div>
                                                <div className="text-[10px] text-slate-500">
                                                    Created {k.createdAt ? new Date(k.createdAt).toLocaleDateString() : '—'}
                                                    {k.lastUsedAt ? ` • Last used ${new Date(k.lastUsedAt).toLocaleDateString()}` : ''}
                                                </div>
                                            </div>
                                            <div className="flex items-center gap-2 shrink-0">
                                                <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold border ${
                                                    k.revokedAt
                                                        ? 'bg-rose-500/10 text-rose-400 border-rose-500/20'
                                                        : 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20'
                                                }`}>
                                                    {k.revokedAt ? 'Revoked' : 'Active'}
                                                </span>
                                                <button
                                                    type="button"
                                                    onClick={() => setConfirmKeyAction({ type: 'regenerate', key: k })}
                                                    className="text-sky-400 hover:underline text-[10px] font-bold"
                                                >
                                                    Regenerate
                                                </button>
                                                {!k.revokedAt && (
                                                    <button
                                                        type="button"
                                                        onClick={() => setConfirmKeyAction({ type: 'revoke', key: k })}
                                                        className="text-rose-400 hover:underline text-[10px] font-bold"
                                                    >
                                                        Revoke
                                                    </button>
                                                )}
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            )}

                            {/* External Software Connection Instructions */}
                            <div className="p-3 rounded-xl bg-[#16181D] border border-[#2D333B] space-y-1.5 text-[11px] text-slate-300">
                                <p className="text-[10px] font-bold uppercase tracking-wider text-white">External Software Connection Guide</p>
                                <p>1. Set request method &amp; URL to <code className="text-emerald-300">POST {externalContactsEndpointUrl}</code>.</p>
                                <p>2. Add header <code className="text-indigo-300">X-API-Key: &lt;YOUR_GENERATED_KEY&gt;</code> and <code className="text-indigo-300">Content-Type: application/json</code>.</p>
                                <p>3. Required fields per contact: <code className="text-white">name</code> and <code className="text-white">phone</code> (max 500 contacts/batch).</p>
                                <p className="text-[10px] text-slate-400">
                                    Optional fields: <code>email</code>, <code>organization</code>, <code>label</code>, <code>source</code>, <code>externalId</code>, <code>dateOfBirth</code>, <code>description</code>, <code>preferredLanguage</code>, <code>timezone</code>, <code>address</code>, plus nested arrays <code>appointments</code>, <code>memberships</code>, <code>payments</code>.
                                </p>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
            )}

            {/* Related Existing Screens Note (Non-duplicating) */}
            {!isSuperAdmin && (
            <div className="p-3 sm:p-3.5 rounded-2xl bg-[#16181D] border border-[#2D333B] flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-slate-400 min-w-0">
                <span className="leading-relaxed break-words">
                    Note: WhatsApp / Social channels remain in <Link to={`/${rolePath}/integrations`} className="text-indigo-300 hover:underline font-semibold">Integrations</Link>, and Ad/Web lead forms remain in <Link to={`/${rolePath}/lead-sources`} className="text-indigo-300 hover:underline font-semibold">Lead Sources</Link>.
                </span>
                {!apiMode && (
                    <span className="text-[11px] text-slate-500 shrink-0">Unconfirmed software names clearly labeled as Demo.</span>
                )}
            </div>
            )}

            {/* Super Admin Integration License Management & Customer-Wise Overview Matrix */}
            {isSuperAdmin && apiMode && (
                <IntegrationLicensesPanel
                    customers={customers}
                    activeCustomerId={activeCustomerId}
                    onSelectCustomer={(id) => setSelectedCustomerId(id)}
                    onLicenseChanged={(id) => {
                        if (id === activeCustomerId) loadApiKeysAndLogs();
                    }}
                />
            )}

            {isSuperAdmin && (
                <div className="bg-[#1C1F26] border border-[#2D333B] rounded-[20px] p-4 sm:p-5 space-y-3">
                    <div className="flex items-center justify-between">
                        <h2 className="text-sm font-bold text-white">Customer-Wise External Integration Status</h2>
                        <span className="text-xs text-slate-400">Click any workspace to manage its integrations</span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                        {customerSummaryRows.map((row) => (
                            <button
                                key={row.customer.id}
                                type="button"
                                onClick={() => setSelectedCustomerId(row.customer.id)}
                                className={`text-left p-3.5 rounded-xl border transition-colors ${row.customer.id === activeCustomerId
                                        ? 'bg-[#8B5CF6]/15 border-[#8B5CF6]'
                                        : 'bg-[#111318] border-[#2D333B] hover:border-[#4B5563]'
                                    }`}
                            >
                                <div className="flex items-center justify-between gap-2">
                                    <span className="text-xs font-bold text-white truncate">{row.customer.companyName}</span>
                                    <span className="text-[10px] font-black uppercase text-emerald-400">
                                        {row.connected}/{row.total} Active
                                    </span>
                                </div>
                                <p className="text-[11px] text-slate-400 mt-1">
                                    Synced: <strong className="text-slate-200">{row.totalSuccess}</strong> • Failed:{' '}
                                    <strong className={row.totalFailed > 0 ? 'text-rose-400' : 'text-slate-300'}>
                                        {row.totalFailed}
                                    </strong>
                                </p>
                            </button>
                        ))}
                    </div>
                </div>
            )}

            {/* Live Sync Progress / Feedback Banner */}
            {(syncingSoftwareId || lastSyncBanner) && (
                <div
                    role="status"
                    className={`rounded-2xl border p-4 space-y-2 ${syncingSoftwareId
                            ? 'bg-indigo-500/10 border-indigo-500/30 text-indigo-200'
                            : lastSyncBanner.failedRecords > 0
                                ? 'bg-amber-500/10 border-amber-500/30 text-amber-200'
                                : 'bg-emerald-500/10 border-emerald-500/30 text-emerald-200'
                        }`}
                >
                    {syncingSoftwareId ? (
                        <>
                            <div className="flex items-center justify-between text-xs font-bold">
                                <span className="flex items-center gap-2">
                                    <Loader2 size={14} className="animate-spin" />
                                    Synchronizing external software records...
                                </span>
                                <span>{syncProgress}%</span>
                            </div>
                            <div className="h-2 w-full bg-[#111318] rounded-full overflow-hidden">
                                <div className="h-full bg-[#8B5CF6] transition-all duration-150" style={{ width: `${syncProgress}%` }} />
                            </div>
                        </>
                    ) : (
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-semibold">
                            <span>
                                Sync completed for <strong>{lastSyncBanner.softwareName}</strong> ({lastSyncBanner.status}):{' '}
                                <strong>{lastSyncBanner.successRecords}</strong> succeeded,{' '}
                                <strong>{lastSyncBanner.failedRecords}</strong> failed.
                            </span>
                            <button
                                type="button"
                                onClick={() => setLastSyncBanner(null)}
                                className="text-xs underline opacity-80 hover:opacity-100"
                            >
                                Dismiss
                            </button>
                        </div>
                    )}
                </div>
            )}

            {/* 5 External Software Cards */}
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5 sm:gap-5">
                {activeIntegrations.map((sw) => {
                    const iconDef = SOFTWARE_ICONS[sw.iconKey] || SOFTWARE_ICONS.erp;
                    const IconComp = iconDef.icon;
                    const isBusy = syncingSoftwareId === sw.id;

                    return (
                        <div
                            key={sw.id}
                            className="bg-[#1C1F26] rounded-2xl sm:rounded-[20px] p-3.5 sm:p-5 border border-[#2D333B] hover:border-[#4B5563] transition-colors flex flex-col justify-between gap-3.5 sm:gap-4 min-w-0"
                        >
                            <div className="space-y-3 min-w-0">
                                <div className="flex items-start justify-between gap-2.5">
                                    <div className={`h-10 w-10 sm:h-11 sm:w-11 rounded-2xl border flex items-center justify-center shrink-0 ${iconDef.style}`}>
                                        <IconComp size={20} />
                                    </div>
                                    <div className="flex flex-wrap items-center justify-end gap-2 shrink-0">
                                        <span
                                            className={`px-2.5 py-0.5 rounded-md text-[10px] font-black uppercase tracking-wider sm:tracking-widest border ${sw.connected
                                                    ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20'
                                                    : 'bg-slate-500/10 text-slate-400 border-slate-500/20'
                                                }`}
                                        >
                                            {sw.connected ? 'Connected' : 'Disconnected'}
                                        </span>
                                        <button
                                            type="button"
                                            role="switch"
                                            aria-checked={sw.enabled}
                                            aria-label={`Toggle ${sw.softwareName}`}
                                            onClick={() => {
                                                toggleExternalIntegration(activeCustomerId, sw.id);
                                                toast.info(`${sw.shortName} ${sw.enabled ? 'disabled' : 'enabled'}.`);
                                            }}
                                            className={`w-11 h-6 rounded-full transition-colors relative shrink-0 ${sw.enabled ? 'bg-[#8B5CF6]' : 'bg-[#2D333B]'
                                                }`}
                                        >
                                            <div
                                                className={`absolute top-[2px] h-5 w-5 bg-white rounded-full transition-all shadow-sm ${sw.enabled ? 'left-[22px]' : 'left-[2px]'
                                                    }`}
                                            />
                                        </button>
                                    </div>
                                </div>

                                <div className="min-w-0">
                                    <span className="text-[10px] font-black uppercase tracking-wider sm:tracking-widest text-indigo-300 block">
                                        {sw.category}
                                    </span>
                                    <h3 className="text-base font-bold text-white mt-0.5 leading-snug break-words">
                                        {sw.softwareName}
                                    </h3>
                                    <p className="text-xs text-slate-400 mt-1.5 leading-relaxed break-words">
                                        {sw.description}
                                    </p>
                                </div>
                            </div>

                            <div className="space-y-3 pt-3 border-t border-[#2D333B]/70">
                                <div className="grid grid-cols-2 gap-2 text-[11px] bg-[#111318] p-2.5 sm:p-3 rounded-xl border border-[#2D333B] min-w-0">
                                    <div className="min-w-0">
                                        <span className="text-slate-500 block">Last Sync</span>
                                        <span className="text-slate-200 font-semibold break-words">{sw.lastSync}</span>
                                    </div>
                                    <div className="text-right min-w-0">
                                        <span className="text-slate-500 block">Sync Status</span>
                                        <span className={`font-bold break-words ${sw.lastSyncStatus === 'Synced'
                                                ? 'text-emerald-400'
                                                : sw.lastSyncStatus === 'Partial Failed'
                                                    ? 'text-amber-300'
                                                    : 'text-slate-400'
                                            }`}>
                                            {sw.lastSyncStatus}
                                        </span>
                                    </div>
                                    <div className="col-span-2 flex flex-wrap justify-between gap-2 pt-1.5 border-t border-[#2D333B]/60 text-[11px]">
                                        <span className="text-slate-400">
                                            Success: <strong className="text-emerald-400">{sw.successCount}</strong>
                                        </span>
                                        <span className="text-slate-400">
                                            Failed: <strong className={sw.failedCount > 0 ? 'text-rose-400' : 'text-slate-300'}>{sw.failedCount}</strong>
                                        </span>
                                    </div>
                                </div>

                                <div className="grid grid-cols-1 min-[340px]:grid-cols-3 gap-2 items-stretch">
                                    <button
                                        type="button"
                                        onClick={() => setConfigModalTarget(sw)}
                                        className="min-h-[38px] py-2 px-2 rounded-xl bg-[#111318] border border-[#2D333B] hover:border-[#8B5CF6] text-xs font-bold text-slate-200 flex items-center justify-center gap-1 transition-colors"
                                    >
                                        <Settings2 size={13} className="shrink-0" />
                                        <span>Configure</span>
                                    </button>
                                    <button
                                        type="button"
                                        onClick={async () => {
                                            const res = await testExternalIntegrationConnection(activeCustomerId, sw.id, false);
                                            if (res.ok) toast.success(res.message || `${sw.shortName || sw.softwareName} test succeeded.`);
                                            else toast.error(res.message || `${sw.shortName || sw.softwareName} test failed.`);
                                        }}
                                        className="min-h-[38px] py-2 px-2 rounded-xl bg-[#111318] border border-[#2D333B] hover:border-emerald-500 text-xs font-bold text-emerald-300 flex items-center justify-center gap-1 transition-colors"
                                    >
                                        <RefreshCw size={13} className="shrink-0" />
                                        <span>Test</span>
                                    </button>
                                    <button
                                        type="button"
                                        disabled={isBusy}
                                        onClick={() => handleTriggerSync(sw.id)}
                                        className="min-h-[38px] py-2 px-2 rounded-xl bg-[#8B5CF6] hover:bg-[#7C3AED] text-xs font-bold text-white flex items-center justify-center gap-1 transition-colors disabled:opacity-60"
                                    >
                                        <Play size={12} className="shrink-0" />
                                        <span>{isBusy ? 'Syncing' : 'Sync'}</span>
                                    </button>
                                </div>
                            </div>
                        </div>
                    );
                })}
            </div>

            {apiMode && !isSuperAdmin && (
                <ExternalDataDashboard
                    activeCustomerId={activeCustomerId}
                    activeCustomerName={activeCustomer?.companyName}
                />
            )}

            {/* Data Sync Preview (Demo mode only) + Activity & Error Logs */}
            <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 sm:gap-6">
                {/* Dummy Data Sync Preview */}
                {!apiMode && (
                <div className="xl:col-span-5 bg-[#1C1F26] rounded-2xl sm:rounded-[20px] border border-[#2D333B] overflow-hidden flex flex-col min-w-0 w-full">
                    <div className="p-[clamp(0.875rem,0.75rem+0.5vw,1.25rem)] border-b border-[#2D333B] bg-[#16181D] space-y-3">
                        <div className="min-w-0">
                            <h2 className="text-[clamp(0.9375rem,0.88rem+0.25vw,1.0625rem)] font-bold text-white leading-snug">
                                {apiMode ? 'Synchronized Data Preview' : 'Synchronized Data Preview (Demo)'}
                            </h2>
                            <p className="text-[clamp(0.75rem,0.72rem+0.12vw,0.8125rem)] text-slate-400 mt-1 leading-relaxed break-words">
                                Sample customer, appointment &amp; payment records for {activeCustomer?.companyName}
                            </p>
                        </div>
                        <div className="flex flex-wrap items-center bg-[#111318] p-1 rounded-xl border border-[#2D333B] gap-1 w-full">
                            {[
                                { id: 'customers', label: 'Customers', icon: Users },
                                { id: 'appointments', label: 'Appointments', icon: Calendar },
                                { id: 'payments', label: 'Payments', icon: CreditCard },
                            ].map((t) => (
                                <button
                                    key={t.id}
                                    type="button"
                                    onClick={() => setPreviewTab(t.id)}
                                    className={`flex-auto min-w-fit min-h-[38px] py-2 px-3 rounded-lg text-[11px] sm:text-xs font-bold inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors ${previewTab === t.id
                                            ? 'bg-[#8B5CF6] text-white'
                                            : 'text-slate-400 hover:text-white'
                                        }`}
                                >
                                    <t.icon size={13} className="shrink-0" />
                                    <span>{t.label}</span>
                                </button>
                            ))}
                        </div>
                    </div>

                    <div className={`p-[clamp(0.75rem,0.65rem+0.4vw,1.125rem)] flex-1 overflow-y-auto max-h-[420px] ${scopedPreviewRecords.length === 0 ? 'flex items-center justify-center min-h-[180px]' : 'space-y-2.5'}`}>
                        {scopedPreviewRecords.length === 0 ? (
                            <div className="py-6 px-3 max-w-md mx-auto text-center text-xs leading-relaxed text-slate-400">
                                No {previewTab} records synced yet for {activeCustomer?.companyName}. Push events to the inbound API endpoint above to populate logs.
                            </div>
                        ) : (
                            scopedPreviewRecords.map((rec) => {
                                const stateLabel = rec.syncStatus || rec.status;
                                return (
                                    <div
                                        key={rec.id}
                                        className="p-3 sm:p-3.5 rounded-xl bg-[#111318] border border-[#2D333B] flex flex-col min-[360px]:flex-row min-[360px]:items-center justify-between gap-2.5 min-w-0"
                                    >
                                        <div className="min-w-0 flex-1">
                                            <div className="flex flex-wrap items-center gap-2">
                                                <span className="text-[11px] font-mono text-indigo-300 shrink-0">{rec.id}</span>
                                                <span className="text-[11px] text-slate-500 break-words">{rec.softwareName}</span>
                                            </div>
                                            <p className="text-xs font-bold text-white break-words mt-0.5">
                                                {rec.name || rec.clientName}
                                            </p>
                                            <p className="text-[11px] text-slate-400 break-words [overflow-wrap:anywhere] mt-0.5">
                                                {previewTab === 'customers'
                                                    ? `${rec.phone} • ${rec.email}`
                                                    : previewTab === 'appointments'
                                                        ? `${rec.scheduledAt} • ${rec.staff}`
                                                        : `${rec.invoiceNo} • ${rec.amount} (${rec.method})`}
                                            </p>
                                        </div>
                                        <span
                                            className={`self-start min-[360px]:self-center shrink-0 px-2 py-0.5 rounded-md text-[10px] font-black uppercase tracking-widest border ${stateLabel === 'Synced'
                                                    ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20'
                                                    : 'bg-rose-500/10 text-rose-400 border-rose-500/20'
                                                }`}
                                        >
                                            {stateLabel}
                                        </span>
                                    </div>
                                );
                            })
                        )}
                    </div>
                </div>
                )}

                {/* Activity & Error Logs with Retry */}
                <div className={`${apiMode ? 'xl:col-span-12' : 'xl:col-span-7'} bg-[#1C1F26] rounded-2xl sm:rounded-[20px] border border-[#2D333B] overflow-hidden flex flex-col min-w-0`}>
                    <div className="p-3.5 sm:p-5 border-b border-[#2D333B]/70 bg-[#16181D] space-y-3">
                        <div className="flex items-start justify-between gap-2.5">
                            <div className="min-w-0 flex-1">
                                <h2 className="text-[15px] sm:text-[16px] font-bold text-white leading-snug">Integration Activity &amp; Error Logs</h2>
                                <p className="text-xs text-slate-400 mt-0.5 leading-relaxed break-words">
                                    Filter sync history or retry failed batches for {activeCustomer?.companyName}
                                </p>
                            </div>
                            <span className="inline-flex items-center h-7 px-2.5 rounded-full text-[11px] font-bold text-slate-300 bg-[#111318] border border-[#2D333B] shrink-0">
                                {filteredLogs.length} logs
                            </span>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                            <div className="relative sm:col-span-5 min-w-0">
                                <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
                                <input
                                    type="text"
                                    aria-label="Search integration logs"
                                    value={logSearch}
                                    onChange={(e) => setLogSearch(e.target.value)}
                                    placeholder="Search log ID, software, note..."
                                    className="w-full h-10 bg-[#111318] border border-[#2D333B] rounded-xl pl-8 pr-3 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-[#8B5CF6]"
                                />
                            </div>
                            <select
                                aria-label="Filter logs by status"
                                value={logStatusFilter}
                                onChange={(e) => setLogStatusFilter(e.target.value)}
                                className="sm:col-span-3 h-10 bg-[#111318] border border-[#2D333B] rounded-xl px-3 text-xs text-white"
                            >
                                <option value="All">All Status</option>
                                <option value="Success">Success</option>
                                <option value="Failed">Failed</option>
                            </select>
                            <div className="sm:col-span-4 grid grid-cols-1 min-[340px]:grid-cols-2 gap-2 min-w-0">
                                <ResponsiveDatePicker
                                    ariaLabel="Logs from date"
                                    value={logDateFrom}
                                    onChange={setLogDateFrom}
                                />
                                <ResponsiveDatePicker
                                    ariaLabel="Logs to date"
                                    value={logDateTo}
                                    onChange={setLogDateTo}
                                />
                            </div>
                        </div>
                    </div>

                    {/* Mobile Activity Cards (< md) */}
                    <div className="md:hidden p-3 space-y-3">
                        {filteredLogs.length === 0 ? (
                            <div className="py-8 px-4 rounded-2xl bg-[#111318] border border-[#2D333B]/70 text-center text-xs text-slate-400">
                                No integration logs match the current search or filters.
                            </div>
                        ) : (
                            filteredLogs.map((log) => (
                                <div
                                    key={log.id}
                                    className="p-3.5 rounded-2xl bg-[#111318] border border-[#2D333B]/80 shadow-sm space-y-2.5 text-xs"
                                >
                                    {/* Card Header: Log ID + Timestamp + Status Badge */}
                                    <div className="flex items-start justify-between gap-2.5">
                                        <div className="min-w-0 flex-1">
                                            <p className="text-xs font-mono font-bold text-white leading-tight break-words">{log.id}</p>
                                            <p className="text-[11px] text-slate-400 mt-0.5">{log.timestamp}</p>
                                        </div>
                                        <span className={`inline-flex items-center px-2.5 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider border shrink-0 ${LOG_STATUS_STYLES[log.status] || LOG_STATUS_STYLES.Success}`}>
                                            {log.status}
                                        </span>
                                    </div>

                                    {/* Software Name & Message Box */}
                                    <div className="rounded-xl bg-[#1C1F26] border border-[#2D333B]/50 p-2.5 space-y-1 min-w-0">
                                        <p className="text-xs font-bold text-indigo-300 leading-snug break-words">{log.softwareName}</p>
                                        <p className="text-[11px] text-slate-300 leading-relaxed break-words">{log.message}</p>
                                    </div>

                                    {/* Footer: Success/Fail Count + Retry / OK Action */}
                                    <div className="pt-2 border-t border-[#2D333B]/50 flex items-center justify-between gap-2.5">
                                        <div className="text-[11px] font-medium">
                                            <span className="text-emerald-400 font-bold">{log.successRecords}</span>
                                            <span className="text-slate-500 mx-1">/</span>
                                            <span className={log.failedRecords > 0 ? 'text-rose-400 font-bold' : 'text-slate-400'}>
                                                {log.failedRecords} fail
                                            </span>
                                        </div>
                                        {log.status === 'Failed' ? (
                                            <button
                                                type="button"
                                                onClick={() => handleRetry(log.id)}
                                                className="inline-flex items-center justify-center gap-1.5 h-8 px-3 rounded-lg bg-rose-500/15 border border-rose-500/30 hover:bg-rose-500 text-xs font-bold text-rose-200 hover:text-white transition-colors shrink-0"
                                            >
                                                <RotateCcw size={12} className="shrink-0" />
                                                <span>Retry</span>
                                            </button>
                                        ) : (
                                            <span className="inline-flex items-center justify-center gap-1 h-8 px-2.5 rounded-lg bg-emerald-500/10 border border-emerald-500/20 text-[11px] text-emerald-400 font-semibold shrink-0">
                                                <CheckCircle2 size={12} className="shrink-0" /> OK
                                            </span>
                                        )}
                                    </div>
                                </div>
                            ))
                        )}
                    </div>

                    {/* Desktop & Tablet Table (>= md) */}
                    <div className="hidden md:block overflow-x-auto flex-1">
                        <table className="w-full text-left border-collapse whitespace-nowrap min-w-[640px]">
                            <thead className="bg-[#111318]">
                                <tr>
                                    <th className="py-3 px-4 text-[10px] font-black uppercase tracking-widest text-slate-400 border-b border-[#2D333B]">Log / Time</th>
                                    <th className="py-3 px-4 text-[10px] font-black uppercase tracking-widest text-slate-400 border-b border-[#2D333B]">Software &amp; Details</th>
                                    <th className="py-3 px-4 text-[10px] font-black uppercase tracking-widest text-slate-400 border-b border-[#2D333B] text-right">Records</th>
                                    <th className="py-3 px-4 text-[10px] font-black uppercase tracking-widest text-slate-400 border-b border-[#2D333B]">Status</th>
                                    <th className="py-3 px-4 text-[10px] font-black uppercase tracking-widest text-slate-400 border-b border-[#2D333B] text-right">Action</th>
                                </tr>
                            </thead>
                            <tbody>
                                {filteredLogs.length === 0 ? (
                                    <tr>
                                        <td colSpan={5} className="py-10 text-center text-xs text-slate-400">
                                            No integration logs match the current search or filters.
                                        </td>
                                    </tr>
                                ) : (
                                    filteredLogs.map((log) => (
                                        <tr key={log.id} className="border-b border-[#2D333B]/50 hover:bg-[#111318] transition-colors">
                                            <td className="py-3 px-4">
                                                <p className="text-xs font-mono font-bold text-white">{log.id}</p>
                                                <p className="text-[11px] text-slate-400">{log.timestamp}</p>
                                            </td>
                                            <td className="py-3 px-4 max-w-[260px] whitespace-normal">
                                                <p className="text-xs font-bold text-indigo-300 break-words">{log.softwareName}</p>
                                                <p className="text-[11px] text-slate-300 leading-snug break-words">{log.message}</p>
                                            </td>
                                            <td className="py-3 px-4 text-xs text-right">
                                                <span className="text-emerald-400 font-bold">{log.successRecords}</span>
                                                <span className="text-slate-500 mx-1">/</span>
                                                <span className={log.failedRecords > 0 ? 'text-rose-400 font-bold' : 'text-slate-400'}>
                                                    {log.failedRecords} fail
                                                </span>
                                            </td>
                                            <td className="py-3 px-4">
                                                <span className={`inline-block px-2.5 py-0.5 rounded-md text-[10px] font-black uppercase tracking-widest border ${LOG_STATUS_STYLES[log.status] || LOG_STATUS_STYLES.Success}`}>
                                                    {log.status}
                                                </span>
                                            </td>
                                            <td className="py-3 px-4 text-right">
                                                {log.status === 'Failed' ? (
                                                    <button
                                                        type="button"
                                                        onClick={() => handleRetry(log.id)}
                                                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-rose-500/15 border border-rose-500/30 hover:bg-rose-500 text-xs font-bold text-rose-200 hover:text-white transition-colors"
                                                    >
                                                        <RotateCcw size={12} />
                                                        <span>Retry</span>
                                                    </button>
                                                ) : (
                                                    <span className="inline-flex items-center gap-1 text-[11px] text-emerald-400">
                                                        <CheckCircle2 size={12} /> OK
                                                    </span>
                                                )}
                                            </td>
                                        </tr>
                                    ))
                                )}
                            </tbody>
                        </table>
                    </div>
                </div>
            </div>

            {confirmKeyAction && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
                    <div className="w-full max-w-sm bg-[#1C1F26] border border-[#2D333B] rounded-2xl p-5 space-y-4 shadow-2xl text-xs">
                        <h3 className="text-sm font-bold text-white">
                            {confirmKeyAction.type === 'revoke' ? 'Revoke API Key?' : 'Regenerate API Key?'}
                        </h3>
                        <p className="text-slate-300 leading-relaxed">
                            {confirmKeyAction.type === 'revoke'
                                ? `Revoking key "${confirmKeyAction.key.name}" (${confirmKeyAction.key.keyPrefix}•••) will immediately stop external software requests using this key.`
                                : `Regenerating "${confirmKeyAction.key.name}" (${confirmKeyAction.key.keyPrefix}•••) will revoke the old key and issue a new key shown only once.`}
                        </p>
                        <div className="flex gap-2.5">
                            <button
                                type="button"
                                onClick={() => setConfirmKeyAction(null)}
                                className="flex-1 min-h-[40px] rounded-xl bg-[#111318] border border-[#2D333B] font-bold text-slate-300"
                            >
                                Cancel
                            </button>
                            <button
                                type="button"
                                disabled={keyActionLoading}
                                onClick={() =>
                                    confirmKeyAction.type === 'revoke'
                                        ? handleRevokeApiKey(confirmKeyAction.key.id)
                                        : handleRegenerateApiKey(confirmKeyAction.key.id)
                                }
                                className={`flex-1 min-h-[40px] rounded-xl font-bold text-white disabled:opacity-60 ${
                                    confirmKeyAction.type === 'revoke'
                                        ? 'bg-rose-600 hover:bg-rose-500'
                                        : 'bg-[#0085F5] hover:bg-[#0070D0]'
                                }`}
                            >
                                {keyActionLoading
                                    ? 'Processing...'
                                    : confirmKeyAction.type === 'revoke'
                                        ? 'Confirm Revoke'
                                        : 'Confirm Regenerate'}
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};

export default ExternalSoftwareIntegrations;
