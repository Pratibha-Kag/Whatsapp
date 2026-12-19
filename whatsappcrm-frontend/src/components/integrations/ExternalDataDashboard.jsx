import React, { useEffect, useState } from 'react';
import {
    AlertCircle,
    Award,
    Calendar,
    ChevronLeft,
    ChevronRight,
    CreditCard,
    Eye,
    Loader2,
    RefreshCw,
    Search,
    Users,
    X,
} from 'lucide-react';
import { apiRequest } from '../../services/api';
import { toast } from '../ui/Toast';

const TABS = [
    { id: 'contacts', label: 'Contacts', icon: Users },
    { id: 'appointments', label: 'Appointments', icon: Calendar },
    { id: 'memberships', label: 'Memberships', icon: Award },
    { id: 'payments', label: 'Payments', icon: CreditCard },
];

const ExternalDataDashboard = ({ activeCustomerId, activeCustomerName }) => {
    const [activeTab, setActiveTab] = useState('contacts');
    const [search, setSearch] = useState('');
    const [statusFilter, setStatusFilter] = useState('');
    const [sourceFilter, setSourceFilter] = useState('');
    const [page, setPage] = useState(1);
    const limit = 10;

    const [items, setItems] = useState([]);
    const [meta, setMeta] = useState({ total: 0, page: 1, limit, totalPages: 1 });
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState(null);

    // Contact Detail modal
    const [detailModal, setDetailModal] = useState(null);
    const [detailLoading, setDetailLoading] = useState(false);

    const tenantQuery =
        activeCustomerId && activeCustomerId !== 'All' && activeCustomerId !== 'platform'
            ? `customerId=${encodeURIComponent(activeCustomerId)}`
            : '';

    const loadData = async () => {
        setLoading(true);
        setError(null);
        try {
            const params = new URLSearchParams();
            params.set('page', String(page));
            params.set('limit', String(limit));
            if (tenantQuery) {
                params.set('customerId', activeCustomerId);
            }
            if (search.trim()) {
                params.set('search', search.trim());
            }

            if (activeTab === 'contacts') {
                if (sourceFilter.trim()) params.set('source', sourceFilter.trim());
                if (statusFilter) params.set('consentStatus', statusFilter);
                const res = await apiRequest(`/contacts?${params.toString()}`);
                setItems(Array.isArray(res?.data) ? res.data : []);
                setMeta(res?.meta || { total: 0, page, limit, totalPages: 1 });
            } else if (activeTab === 'appointments') {
                if (statusFilter) params.set('status', statusFilter);
                const res = await apiRequest(`/appointments?${params.toString()}`);
                setItems(Array.isArray(res?.data) ? res.data : []);
                setMeta(res?.meta || { total: 0, page, limit, totalPages: 1 });
            } else if (activeTab === 'memberships') {
                if (statusFilter) params.set('status', statusFilter);
                const res = await apiRequest(`/external-integrations/memberships?${params.toString()}`);
                setItems(Array.isArray(res?.data) ? res.data : []);
                setMeta(res?.meta || { total: 0, page, limit, totalPages: 1 });
            } else if (activeTab === 'payments') {
                if (statusFilter) params.set('status', statusFilter);
                const res = await apiRequest(`/payments?${params.toString()}`);
                setItems(Array.isArray(res?.data) ? res.data : []);
                setMeta(res?.meta || { total: 0, page, limit, totalPages: 1 });
            }
        } catch (err) {
            const msg = err?.message || `Failed to load ${activeTab}`;
            setError(msg);
            toast.error(msg);
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        setPage(1);
        setStatusFilter('');
        setSourceFilter('');
    }, [activeTab, activeCustomerId]);

    useEffect(() => {
        loadData();
    }, [activeTab, activeCustomerId, page, statusFilter, sourceFilter]);

    const handleSearchSubmit = (e) => {
        e.preventDefault();
        if (page !== 1) {
            setPage(1);
        } else {
            loadData();
        }
    };

    const openContactDetails = async (contact) => {
        setDetailLoading(true);
        setDetailModal({ contact, appointments: [], payments: [] });
        try {
            const cQuery = tenantQuery ? `?${tenantQuery}` : '';
            const phoneQuery = new URLSearchParams({
                page: '1',
                limit: '10',
                search: contact.phone || contact.name || '',
                ...(tenantQuery ? { customerId: activeCustomerId } : {}),
            });
            const payQuery = new URLSearchParams({
                page: '1',
                limit: '10',
                search: contact.name || '',
                ...(tenantQuery ? { customerId: activeCustomerId } : {}),
            });

            const memQuery = new URLSearchParams({
                page: '1',
                limit: '10',
                contactId: contact.id,
                ...(tenantQuery ? { customerId: activeCustomerId } : {}),
            });

            const [contactRes, apptsRes, membershipsRes, paymentsRes] = await Promise.all([
                apiRequest(`/contacts/${encodeURIComponent(contact.id)}${cQuery}`),
                apiRequest(`/appointments?${phoneQuery.toString()}`).catch(() => ({ data: [] })),
                apiRequest(`/external-integrations/memberships?${memQuery.toString()}`).catch(() => ({ data: [] })),
                apiRequest(`/payments?${payQuery.toString()}`).catch(() => ({ data: [] })),
            ]);

            const fullContact = contactRes?.data || contact;
            const appts = (Array.isArray(apptsRes?.data) ? apptsRes.data : []).filter(
                (a) => a.contactId === fullContact.id || a.phone === fullContact.phone
            );
            const mems = Array.isArray(membershipsRes?.data) ? membershipsRes.data : [];
            const pays = (Array.isArray(paymentsRes?.data) ? paymentsRes.data : []).filter(
                (p) => p.contactId === fullContact.id || p.clientName === fullContact.name
            );

            setDetailModal({
                contact: fullContact,
                appointments: appts,
                memberships: mems,
                payments: pays,
            });
        } catch (err) {
            toast.error(err?.message || 'Failed to load contact details');
        } finally {
            setDetailLoading(false);
        }
    };

    const totalPages = Math.max(1, Number(meta?.totalPages || 1));

    return (
        <div className="bg-[#1C1F26] border border-[#2D333B] rounded-[20px] p-4 sm:p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                    <h2 className="text-sm sm:text-base font-bold text-white">External Data Dashboard</h2>
                    <p className="text-xs text-slate-400 mt-0.5">
                        Workspace-scoped imported records for <strong className="text-slate-200">{activeCustomerName || 'Workspace'}</strong>.
                    </p>
                </div>
                <button
                    type="button"
                    onClick={loadData}
                    disabled={loading}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#111318] border border-[#2D333B] hover:border-slate-500 text-xs font-bold text-slate-200 transition disabled:opacity-50 self-start sm:self-auto"
                >
                    <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />
                    <span>Refresh</span>
                </button>
            </div>

            {/* Category Tabs */}
            <div className="flex flex-wrap gap-1.5 bg-[#111318] p-1.5 rounded-xl border border-[#2D333B]">
                {TABS.map((t) => {
                    const Icon = t.icon;
                    return (
                        <button
                            key={t.id}
                            type="button"
                            onClick={() => setActiveTab(t.id)}
                            className={`flex-auto min-w-fit min-h-[38px] py-2 px-3 rounded-lg text-xs font-bold inline-flex items-center justify-center gap-1.5 transition ${
                                activeTab === t.id
                                    ? 'bg-[#8B5CF6] text-white'
                                    : 'text-slate-400 hover:text-white'
                            }`}
                        >
                            <Icon size={14} />
                            <span>{t.label}</span>
                        </button>
                    );
                })}
            </div>

                <>
                    {/* Search & Filters */}
                    <form onSubmit={handleSearchSubmit} className="flex flex-col sm:flex-row gap-2.5">
                        <div className="relative flex-1 min-w-0">
                            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                            <input
                                type="text"
                                value={search}
                                onChange={(e) => setSearch(e.target.value)}
                                placeholder={
                                    activeTab === 'contacts'
                                        ? 'Search name, phone, or email...'
                                        : activeTab === 'appointments'
                                            ? 'Search customer name, phone, or service...'
                                            : activeTab === 'memberships'
                                                ? 'Search plan name, external ID, or customer...'
                                                : 'Search invoice number or client name...'
                                }
                                className="w-full min-h-[40px] pl-9 pr-3 py-2 rounded-xl bg-[#111318] border border-[#2D333B] text-xs text-white focus:outline-none focus:border-[#8B5CF6]"
                            />
                        </div>
                        {activeTab === 'contacts' && (
                            <>
                                <input
                                    type="text"
                                    value={sourceFilter}
                                    onChange={(e) => setSourceFilter(e.target.value)}
                                    placeholder="Filter by source (e.g. Clinic Software)"
                                    className="min-h-[40px] px-3 py-2 rounded-xl bg-[#111318] border border-[#2D333B] text-xs text-white focus:outline-none focus:border-[#8B5CF6]"
                                />
                                <select
                                    value={statusFilter}
                                    onChange={(e) => setStatusFilter(e.target.value)}
                                    className="min-h-[40px] px-3 py-2 rounded-xl bg-[#111318] border border-[#2D333B] text-xs text-white focus:outline-none focus:border-[#8B5CF6]"
                                >
                                    <option value="">All Consent Statuses</option>
                                    <option value="Consent_Pending">Consent Pending</option>
                                    <option value="Opted_In">Opted In</option>
                                    <option value="Opted_Out">Opted Out</option>
                                </select>
                            </>
                        )}
                        {activeTab === 'appointments' && (
                            <select
                                value={statusFilter}
                                onChange={(e) => setStatusFilter(e.target.value)}
                                className="min-h-[40px] px-3 py-2 rounded-xl bg-[#111318] border border-[#2D333B] text-xs text-white focus:outline-none focus:border-[#8B5CF6]"
                            >
                                <option value="">All Statuses</option>
                                <option value="Scheduled">Scheduled</option>
                                <option value="Completed">Completed</option>
                                <option value="Cancelled">Cancelled</option>
                                <option value="NoShow">No Show</option>
                            </select>
                        )}
                        {activeTab === 'memberships' && (
                            <select
                                value={statusFilter}
                                onChange={(e) => setStatusFilter(e.target.value)}
                                className="min-h-[40px] px-3 py-2 rounded-xl bg-[#111318] border border-[#2D333B] text-xs text-white focus:outline-none focus:border-[#8B5CF6]"
                            >
                                <option value="">All Statuses</option>
                                <option value="ACTIVE">Active</option>
                                <option value="PENDING">Pending</option>
                                <option value="EXPIRED">Expired</option>
                                <option value="CANCELLED">Cancelled</option>
                            </select>
                        )}
                        {activeTab === 'payments' && (
                            <select
                                value={statusFilter}
                                onChange={(e) => setStatusFilter(e.target.value)}
                                className="min-h-[40px] px-3 py-2 rounded-xl bg-[#111318] border border-[#2D333B] text-xs text-white focus:outline-none focus:border-[#8B5CF6]"
                            >
                                <option value="">All Statuses</option>
                                <option value="Pending">Pending</option>
                                <option value="Paid">Paid</option>
                                <option value="Overdue">Overdue</option>
                            </select>
                        )}
                        <button
                            type="submit"
                            className="min-h-[40px] px-4 py-2 rounded-xl bg-[#8B5CF6] hover:bg-[#7C3AED] text-xs font-bold text-white shrink-0"
                        >
                            Search
                        </button>
                    </form>

                    {error && (
                        <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/25 text-xs text-rose-300">
                            {error}
                        </div>
                    )}

                    {loading ? (
                        <div className="py-10 text-center text-xs text-slate-400 flex items-center justify-center gap-2">
                            <Loader2 size={15} className="animate-spin" />
                            <span>Loading {activeTab}...</span>
                        </div>
                    ) : items.length === 0 ? (
                        <div className="py-10 text-center text-xs text-slate-400 border border-dashed border-[#2D333B] rounded-xl">
                            No {activeTab} found for this workspace.
                        </div>
                    ) : (
                        <>
                            <div className="overflow-x-auto">
                                {activeTab === 'contacts' && (
                                    <table className="w-full text-left text-xs whitespace-nowrap">
                                        <thead className="bg-[#111318] text-slate-400 text-[10px] font-black uppercase tracking-wider border-b border-[#2D333B]">
                                            <tr>
                                                <th className="p-3">Customer</th>
                                                <th className="p-3">Phone</th>
                                                <th className="p-3">Email</th>
                                                <th className="p-3">External ID</th>
                                                <th className="p-3">Source</th>
                                                <th className="p-3">Imported</th>
                                                <th className="p-3">Status</th>
                                                <th className="p-3 text-right">Details</th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {items.map((c) => (
                                                <tr key={c.id} className="border-b border-[#2D333B]/60 hover:bg-[#111318]/70">
                                                    <td className="p-3 font-bold text-white">{c.name}</td>
                                                    <td className="p-3 font-mono text-slate-300">{c.phone}</td>
                                                    <td className="p-3 text-slate-300">{c.email || '—'}</td>
                                                    <td className="p-3 font-mono text-slate-400">{c.externalId || '—'}</td>
                                                    <td className="p-3 text-slate-300">{c.source || '—'}</td>
                                                    <td className="p-3 text-slate-400">{c.createdAt ? new Date(c.createdAt).toLocaleDateString() : '—'}</td>
                                                    <td className="p-3">
                                                        <span className="px-2 py-0.5 rounded bg-[#111318] border border-[#2D333B] text-[10px] font-bold text-slate-200">
                                                            {c.consentStatus || 'Consent_Pending'}
                                                        </span>
                                                    </td>
                                                    <td className="p-3 text-right">
                                                        <button
                                                            type="button"
                                                            onClick={() => openContactDetails(c)}
                                                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#111318] border border-[#2D333B] hover:border-[#8B5CF6] text-[11px] font-bold text-sky-300"
                                                        >
                                                            <Eye size={12} />
                                                            <span>View</span>
                                                        </button>
                                                    </td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                )}

                                {activeTab === 'appointments' && (
                                    <table className="w-full text-left text-xs whitespace-nowrap">
                                        <thead className="bg-[#111318] text-slate-400 text-[10px] font-black uppercase tracking-wider border-b border-[#2D333B]">
                                            <tr>
                                                <th className="p-3">Customer</th>
                                                <th className="p-3">Phone</th>
                                                <th className="p-3">Service</th>
                                                <th className="p-3">Date &amp; Time</th>
                                                <th className="p-3">External ID</th>
                                                <th className="p-3">Status</th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {items.map((a) => (
                                                <tr key={a.id} className="border-b border-[#2D333B]/60 hover:bg-[#111318]/70">
                                                    <td className="p-3 font-bold text-white">{a.customerName}</td>
                                                    <td className="p-3 font-mono text-slate-300">{a.phone}</td>
                                                    <td className="p-3 text-slate-300">{a.appointmentType}</td>
                                                    <td className="p-3 font-mono text-slate-300">{a.scheduledDate} {a.scheduledTime}</td>
                                                    <td className="p-3 font-mono text-slate-400">{a.externalAppointmentId || a.bookingId || '—'}</td>
                                                    <td className="p-3">
                                                        <span className="px-2 py-0.5 rounded bg-[#111318] border border-[#2D333B] text-[10px] font-bold text-slate-200">
                                                            {a.status}
                                                        </span>
                                                    </td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                )}

                                {activeTab === 'memberships' && (
                                    <table className="w-full text-left text-xs whitespace-nowrap">
                                        <thead className="bg-[#111318] text-slate-400 text-[10px] font-black uppercase tracking-wider border-b border-[#2D333B]">
                                            <tr>
                                                <th className="p-3">Customer</th>
                                                <th className="p-3">Plan Name</th>
                                                <th className="p-3">External ID</th>
                                                <th className="p-3">Start Date</th>
                                                <th className="p-3">Expiry Date</th>
                                                <th className="p-3">Status</th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {items.map((m) => (
                                                <tr key={m.id} className="border-b border-[#2D333B]/60 hover:bg-[#111318]/70">
                                                    <td className="p-3">
                                                        <div className="font-bold text-white">{m.contact?.name || '—'}</div>
                                                        <div className="text-[10px] font-mono text-slate-400">{m.contact?.phone || ''}</div>
                                                    </td>
                                                    <td className="p-3 font-semibold text-slate-200">{m.planName}</td>
                                                    <td className="p-3 font-mono text-slate-400">{m.externalId}</td>
                                                    <td className="p-3 text-slate-400">{m.startDate ? new Date(m.startDate).toLocaleDateString() : '—'}</td>
                                                    <td className="p-3 text-slate-400">{m.expiryDate ? new Date(m.expiryDate).toLocaleDateString() : '—'}</td>
                                                    <td className="p-3">
                                                        <span className="px-2 py-0.5 rounded bg-[#111318] border border-[#2D333B] text-[10px] font-bold text-slate-200">
                                                            {m.status}
                                                        </span>
                                                    </td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                )}

                                {activeTab === 'payments' && (
                                    <table className="w-full text-left text-xs whitespace-nowrap">
                                        <thead className="bg-[#111318] text-slate-400 text-[10px] font-black uppercase tracking-wider border-b border-[#2D333B]">
                                            <tr>
                                                <th className="p-3">Invoice #</th>
                                                <th className="p-3">Client</th>
                                                <th className="p-3">Amount</th>
                                                <th className="p-3">Due Date</th>
                                                <th className="p-3">External ID</th>
                                                <th className="p-3">Status</th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {items.map((p) => (
                                                <tr key={p.id} className="border-b border-[#2D333B]/60 hover:bg-[#111318]/70">
                                                    <td className="p-3 font-mono font-bold text-white">{p.invoiceNumber}</td>
                                                    <td className="p-3 text-slate-300">{p.clientName}</td>
                                                    <td className="p-3 font-mono text-slate-200">{p.currency} {Number(p.amount ?? 0).toFixed(2)}</td>
                                                    <td className="p-3 text-slate-400">{p.dueDate ? new Date(p.dueDate).toLocaleDateString() : '—'}</td>
                                                    <td className="p-3 font-mono text-slate-400">{p.externalPaymentId || '—'}</td>
                                                    <td className="p-3">
                                                        <span className="px-2 py-0.5 rounded bg-[#111318] border border-[#2D333B] text-[10px] font-bold text-slate-200">
                                                            {p.status}
                                                        </span>
                                                    </td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                )}
                            </div>

                            {/* Pagination */}
                            <div className="flex items-center justify-between pt-2 text-xs text-slate-400">
                                <span>
                                    Page {page} of {totalPages} ({meta?.total ?? items.length} records)
                                </span>
                                <div className="flex items-center gap-1.5">
                                    <button
                                        type="button"
                                        disabled={page <= 1}
                                        onClick={() => setPage((p) => Math.max(1, p - 1))}
                                        className="p-1.5 rounded-lg bg-[#111318] border border-[#2D333B] disabled:opacity-40 text-slate-200"
                                        aria-label="Previous page"
                                    >
                                        <ChevronLeft size={14} />
                                    </button>
                                    <button
                                        type="button"
                                        disabled={page >= totalPages}
                                        onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                                        className="p-1.5 rounded-lg bg-[#111318] border border-[#2D333B] disabled:opacity-40 text-slate-200"
                                        aria-label="Next page"
                                    >
                                        <ChevronRight size={14} />
                                    </button>
                                </div>
                            </div>
                        </>
                    )}
                </>

            {/* Contact Record Details Modal */}
            {detailModal && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
                    <div className="w-full max-w-lg max-h-[85vh] overflow-y-auto bg-[#1C1F26] border border-[#2D333B] rounded-2xl p-5 space-y-4 shadow-2xl text-xs">
                        <div className="flex items-center justify-between">
                            <h3 className="text-sm font-bold text-white">Contact Record Details</h3>
                            <button
                                type="button"
                                onClick={() => setDetailModal(null)}
                                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-[#111318]"
                            >
                                <X size={16} />
                            </button>
                        </div>

                        {detailLoading ? (
                            <div className="py-8 text-center text-slate-400 flex items-center justify-center gap-2">
                                <Loader2 size={14} className="animate-spin" />
                                <span>Loading related records...</span>
                            </div>
                        ) : (
                            <>
                                <div className="bg-[#111318] border border-[#2D333B] rounded-xl p-3.5 grid grid-cols-2 gap-2.5">
                                    <div>
                                        <span className="text-[10px] text-slate-500 uppercase block">Name</span>
                                        <span className="font-bold text-white">{detailModal.contact.name}</span>
                                    </div>
                                    <div>
                                        <span className="text-[10px] text-slate-500 uppercase block">Phone</span>
                                        <span className="font-mono text-slate-200">{detailModal.contact.phone}</span>
                                    </div>
                                    <div>
                                        <span className="text-[10px] text-slate-500 uppercase block">Email</span>
                                        <span className="text-slate-200">{detailModal.contact.email || '—'}</span>
                                    </div>
                                    <div>
                                        <span className="text-[10px] text-slate-500 uppercase block">External ID</span>
                                        <span className="font-mono text-slate-200">{detailModal.contact.externalId || '—'}</span>
                                    </div>
                                    <div>
                                        <span className="text-[10px] text-slate-500 uppercase block">Source</span>
                                        <span className="text-slate-200">{detailModal.contact.source || '—'}</span>
                                    </div>
                                    <div>
                                        <span className="text-[10px] text-slate-500 uppercase block">Consent Status</span>
                                        <span className="text-slate-200">{detailModal.contact.consentStatus || 'Consent_Pending'}</span>
                                    </div>
                                </div>

                                <div className="space-y-1.5">
                                    <h4 className="font-bold text-slate-200">Related Appointments ({detailModal.appointments.length})</h4>
                                    {detailModal.appointments.length === 0 ? (
                                        <p className="text-slate-500">No linked appointments found.</p>
                                    ) : (
                                        <div className="space-y-1.5">
                                            {detailModal.appointments.map((a) => (
                                                <div key={a.id} className="p-2.5 rounded-lg bg-[#111318] border border-[#2D333B] flex justify-between gap-2">
                                                    <span className="text-slate-200 font-semibold">{a.appointmentType}</span>
                                                    <span className="font-mono text-slate-400">{a.scheduledDate} {a.scheduledTime} ({a.status})</span>
                                                </div>
                                            ))}
                                        </div>
                                    )}
                                </div>

                                <div className="space-y-1.5">
                                    <h4 className="font-bold text-slate-200">Related Memberships ({(detailModal.memberships || []).length})</h4>
                                    {!(detailModal.memberships || []).length ? (
                                        <p className="text-slate-500">No linked memberships found.</p>
                                    ) : (
                                        <div className="space-y-1.5">
                                            {detailModal.memberships.map((m) => (
                                                <div key={m.id} className="p-2.5 rounded-lg bg-[#111318] border border-[#2D333B] flex justify-between gap-2">
                                                    <span className="text-slate-200 font-semibold">{m.planName}</span>
                                                    <span className="font-mono text-slate-400">
                                                        {m.status}{m.expiryDate ? ` • Exp ${new Date(m.expiryDate).toLocaleDateString()}` : ''}
                                                    </span>
                                                </div>
                                            ))}
                                        </div>
                                    )}
                                </div>

                                <div className="space-y-1.5">
                                    <h4 className="font-bold text-slate-200">Related Payments ({detailModal.payments.length})</h4>
                                    {detailModal.payments.length === 0 ? (
                                        <p className="text-slate-500">No linked payments found.</p>
                                    ) : (
                                        <div className="space-y-1.5">
                                            {detailModal.payments.map((p) => (
                                                <div key={p.id} className="p-2.5 rounded-lg bg-[#111318] border border-[#2D333B] flex justify-between gap-2">
                                                    <span className="font-mono text-slate-200">{p.invoiceNumber}</span>
                                                    <span className="font-mono text-slate-300">{p.currency} {Number(p.amount ?? 0).toFixed(2)} ({p.status})</span>
                                                </div>
                                            ))}
                                        </div>
                                    )}
                                </div>
                            </>
                        )}
                    </div>
                </div>
            )}
        </div>
    );
};

export default ExternalDataDashboard;
