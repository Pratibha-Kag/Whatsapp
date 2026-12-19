import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
    Loader2,
    Plus,
    RefreshCw,
    Search,
    ShieldAlert,
    ShieldCheck,
    X,
} from 'lucide-react';
import { apiRequest } from '../../services/api';
import { toast } from '../ui/Toast';

const LICENSE_STATUS_BADGE = {
    Active: 'bg-emerald-500/10 text-emerald-400 border-emerald-500/25',
    Inactive: 'bg-amber-500/10 text-amber-400 border-amber-500/25',
    Revoked: 'bg-rose-500/10 text-rose-400 border-rose-500/25',
    Unassigned: 'bg-slate-500/10 text-slate-400 border-slate-500/25',
};

const IntegrationLicensesPanel = ({ customers = [], activeCustomerId, onSelectCustomer, onLicenseChanged }) => {
    const [licenses, setLicenses] = useState([]);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState(null);
    const [search, setSearch] = useState('');
    const [statusFilter, setStatusFilter] = useState('All');

    // Assign / Edit modal
    const [modalOpen, setModalOpen] = useState(false);
    const [formState, setFormState] = useState({
        customerId: '',
        softwareName: 'External Software',
        status: 'Active',
        notes: '',
    });
    const [submitting, setSubmitting] = useState(false);

    // Detail modal
    const [detailLicense, setDetailLicense] = useState(null);
    const [loadingDetail, setLoadingDetail] = useState(false);

    // Revoke confirmation
    const [confirmRevokeCustomer, setConfirmRevokeCustomer] = useState(null);
    const [actionLoadingId, setActionLoadingId] = useState(null);

    const loadLicenses = async () => {
        setLoading(true);
        setError(null);
        try {
            const res = await apiRequest('/external-integrations/licenses');
            setLicenses(Array.isArray(res?.data) ? res.data : []);
        } catch (err) {
            const msg = err?.message || 'Failed to load integration licenses';
            setError(msg);
            toast.error(msg);
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        loadLicenses();
    }, []);

    const isAnyModalOpen = Boolean(modalOpen || detailLicense || confirmRevokeCustomer);
    useEffect(() => {
        if (!isAnyModalOpen) return undefined;
        const prevOverflow = document.body.style.overflow;
        document.body.style.overflow = 'hidden';
        return () => {
            document.body.style.overflow = prevOverflow;
        };
    }, [isAnyModalOpen]);

    const licenseByCustomerId = useMemo(() => {
        const map = {};
        for (const lic of licenses) {
            if (lic?.customerId) map[lic.customerId] = lic;
        }
        return map;
    }, [licenses]);

    const rows = useMemo(() => {
        const q = search.trim().toLowerCase();
        return customers
            .map((c) => {
                const lic = licenseByCustomerId[c.id] || null;
                const effectiveStatus = lic ? lic.status : 'Unassigned';
                return { customer: c, license: lic, effectiveStatus };
            })
            .filter(({ customer, license, effectiveStatus }) => {
                if (statusFilter !== 'All' && effectiveStatus !== statusFilter) return false;
                if (!q) return true;
                return (
                    String(customer.companyName || '').toLowerCase().includes(q) ||
                    String(customer.workspaceCode || '').toLowerCase().includes(q) ||
                    String(license?.softwareName || '').toLowerCase().includes(q)
                );
            });
    }, [customers, licenseByCustomerId, search, statusFilter]);

    const openAssignModal = (customer, existingLicense) => {
        setFormState({
            customerId: customer?.id || customers[0]?.id || '',
            softwareName: existingLicense?.softwareName || customer?.assignedSoftware || 'External Software',
            status: existingLicense?.status === 'Inactive' ? 'Inactive' : 'Active',
            notes: existingLicense?.notes || '',
        });
        setModalOpen(true);
    };

    const handleAssignSubmit = async (e) => {
        e.preventDefault();
        if (!formState.customerId) {
            toast.error('Please select a workspace');
            return;
        }
        setSubmitting(true);
        try {
            const payload = {
                customerId: formState.customerId,
                softwareName: formState.softwareName.trim(),
                status: formState.status,
                notes: formState.notes.trim() || null,
            };
            await apiRequest('/external-integrations/licenses', {
                method: 'POST',
                body: payload,
            });
            toast.success('Integration license saved.');
            setModalOpen(false);
            await loadLicenses();
            if (onLicenseChanged) onLicenseChanged(formState.customerId);
        } catch (err) {
            toast.error(err?.message || 'Failed to assign integration license');
        } finally {
            setSubmitting(false);
        }
    };

    const handleStatusAction = async (customerId, action) => {
        setActionLoadingId(customerId);
        try {
            await apiRequest(`/external-integrations/licenses/${encodeURIComponent(customerId)}/${action}`, {
                method: 'PATCH',
            });
            const label = action === 'activate' ? 'activated' : action === 'deactivate' ? 'deactivated' : 'revoked';
            toast.success(`Integration license ${label}.`);
            setConfirmRevokeCustomer(null);
            await loadLicenses();
            if (onLicenseChanged) onLicenseChanged(customerId);
        } catch (err) {
            toast.error(err?.message || `Failed to ${action} license`);
        } finally {
            setActionLoadingId(null);
        }
    };

    const handleViewDetails = async (customerId) => {
        setLoadingDetail(true);
        setDetailLicense({ customerId });
        try {
            const res = await apiRequest(`/external-integrations/licenses/${encodeURIComponent(customerId)}`);
            setDetailLicense(res?.data || null);
        } catch (err) {
            toast.error(err?.message || 'Failed to load license details');
            setDetailLicense(null);
        } finally {
            setLoadingDetail(false);
        }
    };

    return (
        <div className="bg-[#1C1F26] border border-[#2D333B] rounded-[20px] p-4 sm:p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="min-w-0">
                    <div className="flex items-center gap-2">
                        <ShieldCheck size={17} className="text-[#8B5CF6] shrink-0" />
                        <h2 className="text-sm sm:text-base font-bold text-white">Super Admin — Integration Licenses</h2>
                    </div>
                    <p className="text-xs text-slate-400 mt-0.5 leading-relaxed">
                        Assign, activate, deactivate, or revoke external integration licenses per workspace.
                    </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                    <button
                        type="button"
                        onClick={loadLicenses}
                        disabled={loading}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#111318] border border-[#2D333B] hover:border-slate-500 text-xs font-bold text-slate-200 transition disabled:opacity-50"
                    >
                        <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />
                        <span>Refresh</span>
                    </button>
                    <button
                        type="button"
                        onClick={() => openAssignModal(customers.find((c) => c.id === activeCustomerId) || customers[0], null)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#8B5CF6] hover:bg-[#7C3AED] text-xs font-bold text-white transition"
                    >
                        <Plus size={14} />
                        <span>Assign License</span>
                    </button>
                </div>
            </div>

            {/* Search & Filter */}
            <div className="flex flex-col sm:flex-row gap-2.5">
                <div className="relative flex-1 min-w-0">
                    <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                    <input
                        type="text"
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        placeholder="Search workspace name, code, or software..."
                        className="w-full min-h-[40px] pl-9 pr-3 py-2 rounded-xl bg-[#111318] border border-[#2D333B] text-xs text-white focus:outline-none focus:border-[#8B5CF6]"
                    />
                </div>
                <select
                    value={statusFilter}
                    onChange={(e) => setStatusFilter(e.target.value)}
                    className="min-h-[40px] px-3 py-2 rounded-xl bg-[#111318] border border-[#2D333B] text-xs text-white focus:outline-none focus:border-[#8B5CF6]"
                >
                    <option value="All">All Statuses</option>
                    <option value="Active">Active</option>
                    <option value="Inactive">Inactive</option>
                    <option value="Revoked">Revoked</option>
                    <option value="Unassigned">Unassigned</option>
                </select>
            </div>

            {error && (
                <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/25 text-xs text-rose-300 flex items-center gap-2">
                    <ShieldAlert size={15} className="shrink-0" />
                    <span>{error}</span>
                </div>
            )}

            {loading && licenses.length === 0 ? (
                <div className="py-8 text-center text-xs text-slate-400 flex items-center justify-center gap-2">
                    <Loader2 size={15} className="animate-spin" />
                    <span>Loading workspace licenses...</span>
                </div>
            ) : rows.length === 0 ? (
                <div className="py-8 text-center text-xs text-slate-400 border border-dashed border-[#2D333B] rounded-xl">
                    No workspaces match your current filter.
                </div>
            ) : (
                <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs whitespace-nowrap">
                        <thead className="bg-[#111318] text-slate-400 text-[10px] font-black uppercase tracking-wider border-b border-[#2D333B]">
                            <tr>
                                <th className="p-3">Workspace</th>
                                <th className="p-3">Software Name</th>
                                <th className="p-3">License Status</th>
                                <th className="p-3">Assigned Date</th>
                                <th className="p-3 text-right">Actions</th>
                            </tr>
                        </thead>
                        <tbody>
                            {rows.map(({ customer, license, effectiveStatus }) => {
                                const isBusy = actionLoadingId === customer.id;
                                return (
                                    <tr key={customer.id} className="border-b border-[#2D333B]/60 hover:bg-[#111318]/70">
                                        <td className="p-3">
                                            <button
                                                type="button"
                                                onClick={() => onSelectCustomer && onSelectCustomer(customer.id)}
                                                className="text-left group"
                                            >
                                                <div className="font-bold text-white group-hover:text-[#8B5CF6] transition">
                                                    {customer.companyName}
                                                </div>
                                                <div className="text-[10px] text-slate-500 font-mono">
                                                    {customer.workspaceCode || customer.id.slice(0, 8)}
                                                </div>
                                            </button>
                                        </td>
                                        <td className="p-3 text-slate-300">{license?.softwareName || '—'}</td>
                                        <td className="p-3">
                                            <span className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[10px] font-bold ${LICENSE_STATUS_BADGE[effectiveStatus] || LICENSE_STATUS_BADGE.Unassigned}`}>
                                                {effectiveStatus}
                                            </span>
                                        </td>
                                        <td className="p-3 text-slate-400">
                                            {license?.createdAt ? new Date(license.createdAt).toLocaleDateString() : '—'}
                                        </td>
                                        <td className="p-3 text-right">
                                            <div className="inline-flex items-center gap-1.5 flex-wrap justify-end">
                                                {(!license || license.status !== 'Revoked') && (
                                                    <button
                                                        type="button"
                                                        onClick={() => openAssignModal(customer, license)}
                                                        className="px-2.5 py-1 rounded-lg bg-[#111318] border border-[#2D333B] hover:border-[#8B5CF6] text-[11px] font-bold text-slate-200"
                                                    >
                                                        {license ? 'Edit' : 'Assign'}
                                                    </button>
                                                )}
                                                {license && (
                                                    <>
                                                        <button
                                                            type="button"
                                                            onClick={() => handleViewDetails(customer.id)}
                                                            className="px-2.5 py-1 rounded-lg bg-[#111318] border border-[#2D333B] hover:border-sky-500 text-[11px] font-bold text-sky-300"
                                                        >
                                                            Details
                                                        </button>
                                                        {license.status !== 'Active' && (
                                                            <button
                                                                type="button"
                                                                disabled={isBusy}
                                                                onClick={() => handleStatusAction(customer.id, 'activate')}
                                                                className="px-2.5 py-1 rounded-lg bg-emerald-500/10 border border-emerald-500/30 hover:bg-emerald-500/20 text-[11px] font-bold text-emerald-300 disabled:opacity-50"
                                                            >
                                                                Activate
                                                            </button>
                                                        )}
                                                        {license.status === 'Active' && (
                                                            <button
                                                                type="button"
                                                                disabled={isBusy}
                                                                onClick={() => handleStatusAction(customer.id, 'deactivate')}
                                                                className="px-2.5 py-1 rounded-lg bg-amber-500/10 border border-amber-500/30 hover:bg-amber-500/20 text-[11px] font-bold text-amber-300 disabled:opacity-50"
                                                            >
                                                                Deactivate
                                                            </button>
                                                        )}
                                                        {license.status !== 'Revoked' && (
                                                            <button
                                                                type="button"
                                                                disabled={isBusy}
                                                                onClick={() => setConfirmRevokeCustomer(customer)}
                                                                className="px-2.5 py-1 rounded-lg bg-rose-500/10 border border-rose-500/30 hover:bg-rose-500/20 text-[11px] font-bold text-rose-300 disabled:opacity-50"
                                                            >
                                                                Revoke
                                                            </button>
                                                        )}
                                                    </>
                                                )}
                                            </div>
                                        </td>
                                    </tr>
                                );
                            })}
                        </tbody>
                    </table>
                </div>
            )}

            {/* Compact Assign / Update License Modal (Portaled to document.body) */}
            {modalOpen && createPortal(
                <div
                    className="super-admin-glass-root glassmorphism-admin-root fixed inset-0 z-[9999] bg-[#0F2A4A]/45 backdrop-blur-md flex items-center justify-center p-4 overflow-y-auto"
                    onClick={() => setModalOpen(false)}
                >
                    <div
                        role="dialog"
                        aria-modal="true"
                        aria-labelledby="assign-license-modal-title"
                        style={{ background: 'linear-gradient(180deg, #FFFFFF 0%, #EDF5FD 100%)' }}
                        className="glass-modal-dialog w-full max-w-[500px] max-h-[85vh] bg-white border border-sky-200/90 rounded-2xl shadow-2xl flex flex-col overflow-hidden text-[#182B36] my-auto"
                        onClick={(e) => e.stopPropagation()}
                    >
                        <div className="px-5 py-4 border-b border-sky-100 bg-[#F0F7FF] flex items-center justify-between gap-3 shrink-0">
                            <div>
                                <h3 id="assign-license-modal-title" className="text-sm sm:text-base font-black text-[#182B36]">
                                    Assign / Update Integration License
                                </h3>
                                <p className="text-[11px] text-[#486581] mt-0.5">
                                    Control external software API access for a workspace.
                                </p>
                            </div>
                            <button
                                type="button"
                                onClick={() => setModalOpen(false)}
                                className="p-1.5 rounded-lg text-[#486581] hover:text-[#182B36] hover:bg-sky-100/70 transition"
                                aria-label="Close modal"
                            >
                                <X size={16} />
                            </button>
                        </div>

                        <form onSubmit={handleAssignSubmit} className="flex flex-col flex-1 min-h-0 overflow-hidden">
                            <div className="p-5 space-y-4 overflow-y-auto flex-1 min-h-0 text-xs">
                                <div className="space-y-1.5">
                                    <label htmlFor="license-workspace-select" className="font-bold text-[#182B36] block">
                                        Workspace <span className="text-rose-500">*</span>
                                    </label>
                                    <select
                                        id="license-workspace-select"
                                        value={formState.customerId}
                                        onChange={(e) => setFormState((s) => ({ ...s, customerId: e.target.value }))}
                                        className="w-full min-h-[42px] bg-white border border-sky-200 rounded-xl px-3.5 py-2 text-xs font-semibold text-[#182B36] focus:outline-none focus:border-[#0085F5] focus:ring-2 focus:ring-[#0085F5]/20"
                                        required
                                    >
                                        <option value="" disabled>Select a workspace</option>
                                        {customers.map((c) => (
                                            <option key={c.id} value={c.id}>
                                                {c.companyName} ({c.workspaceCode || c.id.slice(0, 8)})
                                            </option>
                                        ))}
                                    </select>
                                </div>

                                <div className="space-y-1.5">
                                    <label htmlFor="license-software-input" className="font-bold text-[#182B36] block">
                                        Software Name <span className="text-rose-500">*</span>
                                    </label>
                                    <input
                                        id="license-software-input"
                                        type="text"
                                        value={formState.softwareName}
                                        onChange={(e) => setFormState((s) => ({ ...s, softwareName: e.target.value }))}
                                        placeholder="e.g., Clinic ERP / Dental Software"
                                        className="w-full min-h-[42px] bg-white border border-sky-200 rounded-xl px-3.5 py-2 text-xs font-semibold text-[#182B36] placeholder:text-slate-400 focus:outline-none focus:border-[#0085F5] focus:ring-2 focus:ring-[#0085F5]/20"
                                        minLength={2}
                                        maxLength={128}
                                        required
                                    />
                                </div>

                                <div className="space-y-1.5">
                                    <label htmlFor="license-status-select" className="font-bold text-[#182B36] block">
                                        License Status
                                    </label>
                                    <select
                                        id="license-status-select"
                                        value={formState.status}
                                        onChange={(e) => setFormState((s) => ({ ...s, status: e.target.value }))}
                                        className="w-full min-h-[42px] bg-white border border-sky-200 rounded-xl px-3.5 py-2 text-xs font-semibold text-[#182B36] focus:outline-none focus:border-[#0085F5] focus:ring-2 focus:ring-[#0085F5]/20"
                                    >
                                        <option value="Active">Active</option>
                                        <option value="Inactive">Inactive</option>
                                    </select>
                                </div>

                                <div className="space-y-1.5">
                                    <label htmlFor="license-notes-input" className="font-bold text-[#182B36] block">
                                        Internal Notes <span className="text-[#627D98] font-normal">(Optional)</span>
                                    </label>
                                    <textarea
                                        id="license-notes-input"
                                        rows={2}
                                        value={formState.notes}
                                        onChange={(e) => setFormState((s) => ({ ...s, notes: e.target.value }))}
                                        maxLength={255}
                                        placeholder="Optional internal reference note..."
                                        className="w-full bg-white border border-sky-200 rounded-xl px-3.5 py-2.5 text-xs text-[#182B36] placeholder:text-slate-400 focus:outline-none focus:border-[#0085F5] focus:ring-2 focus:ring-[#0085F5]/20 resize-none"
                                    />
                                </div>
                            </div>

                            <div className="px-5 py-3.5 border-t border-sky-100 bg-[#F0F7FF] flex gap-2.5 shrink-0 text-xs">
                                <button
                                    type="button"
                                    onClick={() => setModalOpen(false)}
                                    className="flex-1 min-h-[42px] rounded-xl bg-white border border-sky-200 font-bold text-[#486581] hover:text-[#182B36] hover:bg-sky-50 transition"
                                >
                                    Cancel
                                </button>
                                <button
                                    type="submit"
                                    disabled={submitting}
                                    className="flex-1 min-h-[42px] rounded-xl bg-[#0085F5] hover:bg-[#0070D0] disabled:opacity-60 font-bold text-white shadow-sm transition"
                                >
                                    {submitting ? 'Saving...' : 'Save License'}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>,
                document.body
            )}

            {/* License Details Modal (Portaled to document.body) */}
            {detailLicense && createPortal(
                <div
                    className="super-admin-glass-root glassmorphism-admin-root fixed inset-0 z-[9999] bg-[#0F2A4A]/45 backdrop-blur-md flex items-center justify-center p-4 overflow-y-auto"
                    onClick={() => setDetailLicense(null)}
                >
                    <div
                        role="dialog"
                        aria-modal="true"
                        style={{ background: 'linear-gradient(180deg, #FFFFFF 0%, #EDF5FD 100%)' }}
                        className="glass-modal-dialog w-full max-w-[480px] max-h-[85vh] bg-white border border-sky-200/90 rounded-2xl shadow-2xl flex flex-col overflow-hidden text-[#182B36] text-xs my-auto"
                        onClick={(e) => e.stopPropagation()}
                    >
                        <div className="px-5 py-4 border-b border-sky-100 bg-[#F0F7FF] flex items-center justify-between shrink-0">
                            <h3 className="text-sm font-black text-[#182B36]">Integration License Details</h3>
                            <button
                                type="button"
                                onClick={() => setDetailLicense(null)}
                                className="p-1.5 rounded-lg text-[#486581] hover:text-[#182B36] hover:bg-sky-100/70"
                                aria-label="Close modal"
                            >
                                <X size={16} />
                            </button>
                        </div>
                        <div className="p-5 overflow-y-auto flex-1">
                            {loadingDetail ? (
                                <div className="py-6 text-center text-[#486581] flex items-center justify-center gap-2">
                                    <Loader2 size={14} className="animate-spin" />
                                    <span>Loading details...</span>
                                </div>
                            ) : (
                                <div className="space-y-2.5 bg-white border border-sky-200/80 rounded-xl p-4">
                                    <div className="flex justify-between gap-2">
                                        <span className="text-[#486581]">Workspace:</span>
                                        <span className="font-bold text-[#182B36]">{detailLicense.customer?.companyName || detailLicense.customerId}</span>
                                    </div>
                                    <div className="flex justify-between gap-2">
                                        <span className="text-[#486581]">Status:</span>
                                        <span className="font-bold text-[#182B36]">{detailLicense.status || 'Unassigned'}</span>
                                    </div>
                                    <div className="flex justify-between gap-2">
                                        <span className="text-[#486581]">Software:</span>
                                        <span className="font-semibold text-[#182B36]">{detailLicense.softwareName || '—'}</span>
                                    </div>
                                    <div className="flex justify-between gap-2">
                                        <span className="text-[#486581]">Assigned Date:</span>
                                        <span className="text-[#182B36]">{detailLicense.createdAt ? new Date(detailLicense.createdAt).toLocaleString() : '—'}</span>
                                    </div>
                                    <div className="flex justify-between gap-2">
                                        <span className="text-[#486581]">Updated At:</span>
                                        <span className="text-[#182B36]">{detailLicense.updatedAt ? new Date(detailLicense.updatedAt).toLocaleString() : '—'}</span>
                                    </div>
                                    {detailLicense.notes && (
                                        <div className="pt-2 border-t border-sky-100 text-[#182B36]">
                                            <span className="text-[#486581] block mb-0.5 font-semibold">Notes:</span>
                                            {detailLicense.notes}
                                        </div>
                                    )}
                                </div>
                            )}
                        </div>
                        <div className="px-5 py-3 border-t border-sky-100 bg-[#F0F7FF] flex justify-end shrink-0">
                            <button
                                type="button"
                                onClick={() => setDetailLicense(null)}
                                className="px-4 min-h-[38px] rounded-xl bg-white border border-sky-200 font-bold text-[#486581] hover:text-[#182B36]"
                            >
                                Close
                            </button>
                        </div>
                    </div>
                </div>,
                document.body
            )}

            {/* Revoke Confirmation Modal (Portaled to document.body) */}
            {confirmRevokeCustomer && createPortal(
                <div
                    className="super-admin-glass-root glassmorphism-admin-root fixed inset-0 z-[9999] bg-[#0F2A4A]/45 backdrop-blur-md flex items-center justify-center p-4 overflow-y-auto"
                    onClick={() => setConfirmRevokeCustomer(null)}
                >
                    <div
                        role="dialog"
                        aria-modal="true"
                        style={{ background: 'linear-gradient(180deg, #FFFFFF 0%, #EDF5FD 100%)' }}
                        className="glass-modal-dialog w-full max-w-sm bg-white border border-sky-200/90 rounded-2xl p-5 space-y-4 shadow-2xl text-xs text-[#182B36] my-auto"
                        onClick={(e) => e.stopPropagation()}
                    >
                        <h3 className="text-sm font-black text-[#182B36]">Revoke Integration License?</h3>
                        <p className="text-[#486581] leading-relaxed">
                            Revoking the license for <strong className="text-[#182B36]">{confirmRevokeCustomer.companyName}</strong> will immediately block all external API key requests (<code className="text-[#182B36]">POST /api/v1/external/contacts</code>) for this workspace.
                        </p>
                        <div className="flex gap-2.5">
                            <button
                                type="button"
                                onClick={() => setConfirmRevokeCustomer(null)}
                                className="flex-1 min-h-[40px] rounded-xl bg-white border border-sky-200 font-bold text-[#486581] hover:text-[#182B36]"
                            >
                                Cancel
                            </button>
                            <button
                                type="button"
                                disabled={actionLoadingId === confirmRevokeCustomer.id}
                                onClick={() => handleStatusAction(confirmRevokeCustomer.id, 'revoke')}
                                className="flex-1 min-h-[40px] rounded-xl bg-rose-600 hover:bg-rose-500 disabled:opacity-60 font-bold text-white shadow-sm"
                            >
                                {actionLoadingId === confirmRevokeCustomer.id ? 'Revoking...' : 'Confirm Revoke'}
                            </button>
                        </div>
                    </div>
                </div>,
                document.body
            )}
        </div>
    );
};

export default IntegrationLicensesPanel;
