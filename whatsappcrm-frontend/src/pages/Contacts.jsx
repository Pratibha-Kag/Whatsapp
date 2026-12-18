import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
    Search,
    Filter,
    Columns,
    Eye,
    X,
    MessageSquare,
    Phone,
    Mail,
    Tag,
    Calendar,
    Building2,
    ShoppingBag,
    Activity,
    Download,
    Upload,
    Plus,
    Edit3,
    Trash2,
    ChevronLeft,
    ChevronRight,
    ChevronsLeft,
    ChevronsRight,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import useAppStore, { getRolePath, normalizeRoleKey } from '../store/useStore';
import { isApiAuthEnabled } from '../services/api';
import useWhatsAppStore from '../store/useWhatsAppStore';
import { exportRowsToCsv, phonesMatch, resolveScopedCustomerId } from '../lib/crmUtils';
import { parseSpreadsheetFile } from '../lib/spreadsheetParser';
import { toast } from '../components/ui/Toast';

const CHANNEL_BADGES = {
    WhatsApp: { bg: 'bg-emerald-500/12 text-emerald-700 border-emerald-500/25', short: 'WA' },
    Telegram: { bg: 'bg-sky-500/12 text-sky-700 border-sky-500/25', short: 'TG' },
    Facebook: { bg: 'bg-blue-500/12 text-[#0085F5] border-blue-500/25', short: 'f' },
    'Meta Ads': { bg: 'bg-blue-500/12 text-[#0085F5] border-blue-500/25', short: 'M' },
    'Google Ads': { bg: 'bg-amber-500/12 text-amber-700 border-amber-500/25', short: 'G' },
    'Google Sheets': { bg: 'bg-emerald-500/12 text-emerald-700 border-emerald-500/25', short: 'S' },
    Website: { bg: 'bg-purple-500/12 text-purple-700 border-purple-500/25', short: 'W' },
};

const Contacts = () => {
    const navigate = useNavigate();
    const { role, user, selectedAccount, contacts, leads, customers, fetchContacts, fetchLeads, fetchCustomers, addContact, updateContact, deleteContact, bulkImportContacts } = useAppStore();
    const {
        openOrCreateConversationForLead,
        telegramSubscribersByCustomer,
        loadingTelegramSubscribers,
        fetchTelegramSubscribers,
    } = useWhatsAppStore();

    const normalizedRole = normalizeRoleKey(role);
    const isSuperAdmin = normalizedRole === 'SUPER_ADMIN';
    const isCustomerAdmin = ['ADMIN', 'CUSTOMER_ADMIN'].includes(normalizedRole);
    const isAgent = ['AGENT', 'CUSTOMER_SUPPORT', 'SUPPORT'].includes(normalizedRole);

    useEffect(() => {
        if (!isApiAuthEnabled()) return;
        fetchContacts().catch((err) => toast.error(err?.message || 'Failed to load contacts.'));
        fetchLeads().catch((err) => toast.error(err?.message || 'Failed to load leads.'));
        if (isSuperAdmin) {
            fetchCustomers().catch((err) => toast.error(err?.message || 'Failed to load workspaces.'));
        }
    }, [isSuperAdmin, fetchContacts, fetchLeads, fetchCustomers]);

    const [searchQuery, setSearchQuery] = useState('');
    const [showFilters, setShowFilters] = useState(false);
    const [showColumnsMenu, setShowColumnsMenu] = useState(false);
    const columnsMenuRef = useRef(null);

    useEffect(() => {
        if (!showColumnsMenu) return undefined;
        const handleOutsideClick = (event) => {
            if (columnsMenuRef.current && !columnsMenuRef.current.contains(event.target)) {
                setShowColumnsMenu(false);
            }
        };
        const handleEscape = (event) => {
            if (event.key === 'Escape') {
                setShowColumnsMenu(false);
            }
        };
        document.addEventListener('mousedown', handleOutsideClick);
        document.addEventListener('keydown', handleEscape);
        return () => {
            document.removeEventListener('mousedown', handleOutsideClick);
            document.removeEventListener('keydown', handleEscape);
        };
    }, [showColumnsMenu]);

    const [customerFilter, setCustomerFilter] = useState('All');
    const [channelFilter, setChannelFilter] = useState('All');
    const [labelFilter, setLabelFilter] = useState('All');
    const [pageSize, setPageSize] = useState(10);
    const [currentPage, setCurrentPage] = useState(1);

    const [visibleCols, setVisibleCols] = useState({
        channels: true,
        contactDetails: true,
        label: true,
        lastContacted: true,
    });

    const [selectedContact, setSelectedContact] = useState(null);
    const [activeTab, setActiveTab] = useState('Profile');
    const [contactFormOpen, setContactFormOpen] = useState(false);
    const [editingContact, setEditingContact] = useState(null);
    const [contactForm, setContactForm] = useState({ name: '', phone: '', email: '', companyName: '', label: '', dateOfBirth: '', source: 'Manual', consentStatus: 'Opted In' });
    const [isSavingContact, setIsSavingContact] = useState(false);
    const [importModalOpen, setImportModalOpen] = useState(false);
    const [importRows, setImportRows] = useState([]);
    const [isImporting, setIsImporting] = useState(false);

    const scopedCustomerId = resolveScopedCustomerId(role, selectedAccount, customerFilter, user);

    useEffect(() => {
        if (!isApiAuthEnabled() || channelFilter !== 'Telegram') return;
        fetchTelegramSubscribers(scopedCustomerId).catch(() => {});
    }, [channelFilter, scopedCustomerId, fetchTelegramSubscribers]);

    const telegramSubKey =
        scopedCustomerId && scopedCustomerId !== 'All' && scopedCustomerId !== 'platform'
            ? scopedCustomerId
            : '__default__';
    const telegramSubscriberRows = useMemo(() => {
        const list = telegramSubscribersByCustomer?.[telegramSubKey] || [];
        return list.map((sub) => ({
            id: sub.contactId || sub.conversationId || `tg-${sub.chatId}`,
            customerId: scopedCustomerId,
            name: sub.name || `Telegram User (${sub.chatId})`,
            phone: `Chat ID: ${sub.chatId}`,
            email: '',
            channel: 'Telegram',
            source: 'Telegram /start',
            label: sub.consentStatus === 'Opted_In' ? 'Opted In' : sub.consentStatus,
            consentStatus: sub.consentStatus || 'Opted_In',
            lastContactedAt: sub.lastActiveAt || null,
        }));
    }, [telegramSubscribersByCustomer, telegramSubKey, scopedCustomerId]);

    const scopedBaseContacts = useMemo(() => {
        if (scopedCustomerId === '__unassigned__') return [];
        const byTenant = scopedCustomerId === 'All'
            ? contacts
            : contacts.filter((c) => c.customerId === scopedCustomerId);

        if (!isAgent) return byTenant;

        // Agents only view contacts assigned directly to them (or matching one of their assigned leads in this tenant)
        const myAssignedLeads = (leads || []).filter(
            (l) => l.customerId === scopedCustomerId && l.assigned_to === user?.id
        );
        return byTenant.filter((c) => {
            if (c.assigned_to && c.assigned_to === user?.id) return true;
            return myAssignedLeads.some((l) => phonesMatch(l.phone, c.phone));
        });
    }, [contacts, leads, scopedCustomerId, isAgent, user?.id]);

    const channelOptions = useMemo(
        () => [
            'All',
            'Telegram',
            ...new Set(scopedBaseContacts.map((c) => c.channel).filter((ch) => Boolean(ch) && ch !== 'Telegram')),
        ],
        [scopedBaseContacts]
    );
    const labelOptions = useMemo(
        () => ['All', ...new Set(scopedBaseContacts.map((c) => c.label).filter(Boolean))],
        [scopedBaseContacts]
    );

    const filteredContacts = useMemo(() => {
        const q = searchQuery.trim().toLowerCase();
        const sourceRows = channelFilter === 'Telegram' && isApiAuthEnabled()
            ? telegramSubscriberRows
            : scopedBaseContacts;
        return sourceRows.filter((c) => {
            if (channelFilter !== 'All' && c.channel !== channelFilter) return false;
            if (labelFilter !== 'All' && c.label !== labelFilter) return false;
            if (q) {
                return (
                    (c.name || '').toLowerCase().includes(q) ||
                    (c.phone || '').toLowerCase().includes(q) ||
                    (c.email || '').toLowerCase().includes(q) ||
                    (c.label || '').toLowerCase().includes(q) ||
                    (c.companyName || '').toLowerCase().includes(q)
                );
            }
            return true;
        });
    }, [scopedBaseContacts, telegramSubscriberRows, channelFilter, labelFilter, searchQuery]);

    const totalPages = Math.max(1, Math.ceil(filteredContacts.length / pageSize));
    const safePage = Math.min(currentPage, totalPages);
    const paginatedContacts = filteredContacts.slice(
        (safePage - 1) * pageSize,
        safePage * pageSize
    );

    const toggleColumn = (key) => {
        setVisibleCols((prev) => ({ ...prev, [key]: !prev[key] }));
    };

    const handleExportContacts = () => {
        if (filteredContacts.length === 0) {
            toast.error('No contacts match the current filters to export.');
            return;
        }
        exportRowsToCsv(
            ['ID', 'Full Name', 'Phone', 'Email', 'Channel', 'Source', 'Label', 'Customer', 'Last Contacted'],
            filteredContacts.map((c) => [
                c.id,
                c.name,
                c.phone || 'Not available',
                c.email || 'Not available',
                c.channel,
                c.source || c.channel,
                c.label,
                c.companyName || '-',
                c.lastContacted,
            ]),
            `CRM_Contacts_${new Date().toISOString().split('T')[0]}.csv`
        );
        toast.success(`Exported ${filteredContacts.length} contact(s) to CSV.`);
    };

    const roleInboxPath = `/${getRolePath(role)}/inbox`;

    const openCreateContactModal = () => {
        setEditingContact(null);
        setContactForm({ name: '', phone: '', email: '', companyName: '', label: '', dateOfBirth: '' });
        setContactFormOpen(true);
    };

    const openEditContactModal = (contact) => {
        setEditingContact(contact);
        setContactForm({
            name: contact.name || '',
            phone: contact.phone || '',
            email: contact.email || '',
            companyName: contact.companyName || '',
            label: contact.label || '',
            dateOfBirth: contact.dateOfBirth ? String(contact.dateOfBirth).slice(0, 10) : '',
        });
        setContactFormOpen(true);
    };

    const handleSaveContact = async (e) => {
        e.preventDefault();
        if (!contactForm.name.trim() || !contactForm.phone.trim()) {
            toast.error('Name and phone are required.');
            return;
        }
        if (isSuperAdmin && !editingContact && (scopedCustomerId === 'All' || scopedCustomerId === '__unassigned__')) {
            toast.error('Please select a specific Customer Workspace in the filter before creating a contact.');
            return;
        }
        setIsSavingContact(true);
        try {
            const payload = {
                ...contactForm,
                customerId: scopedCustomerId !== 'All' && scopedCustomerId !== '__unassigned__' ? scopedCustomerId : undefined,
                dateOfBirth: contactForm.dateOfBirth || null,
            };
            if (editingContact) {
                await updateContact(editingContact.id, payload);
                toast.success('Contact updated successfully.');
            } else {
                await addContact(payload);
                toast.success('Contact added successfully.');
            }
            setContactFormOpen(false);
            setEditingContact(null);
        } catch (err) {
            toast.error(err?.message || 'Failed to save contact.');
        } finally {
            setIsSavingContact(false);
        }
    };

    const handleDeleteContact = async (contact) => {
        if (!window.confirm(`Delete contact "${contact.name}"?`)) return;
        try {
            await deleteContact(contact.id);
            if (selectedContact?.id === contact.id) setSelectedContact(null);
            toast.success('Contact deleted.');
        } catch (err) {
            toast.error(err?.message || 'Failed to delete contact.');
        }
    };

    const handleCsvFileChange = async (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        try {
            const { headers: rawHeaders, rows } = await parseSpreadsheetFile(file);
            const headers = rawHeaders.map((h) => String(h || '').trim().toLowerCase());
            const idx = (keys) => headers.findIndex((h) => keys.some((k) => h.includes(k)));
            const nameIdx = idx(['name', 'full']);
            const phoneIdx = idx(['phone', 'mobile', 'whatsapp']);
            const emailIdx = idx(['email', 'mail']);
            const companyIdx = idx(['company', 'business']);
            const labelIdx = idx(['label', 'tag']);
            const dobIdx = idx(['dob', 'birth']);

            if (phoneIdx < 0) {
                toast.error('File header must contain a Phone / Mobile / WhatsApp column.');
                return;
            }

            const parsed = rows.map((cols) => ({
                name: (nameIdx >= 0 ? String(cols[nameIdx] || '').trim() : '') || 'Contact',
                phone: String(cols[phoneIdx] || '').trim(),
                email: emailIdx >= 0 && cols[emailIdx] ? String(cols[emailIdx]).trim() : null,
                companyName: companyIdx >= 0 && cols[companyIdx] ? String(cols[companyIdx]).trim() : null,
                label: labelIdx >= 0 && cols[labelIdx] ? String(cols[labelIdx]).trim() : null,
                dateOfBirth: dobIdx >= 0 && cols[dobIdx] ? String(cols[dobIdx]).trim() : null,
            })).filter((r) => r.phone.length >= 6);

            setImportRows(parsed);
            if (parsed.length === 0) {
                toast.warning('No valid phone numbers found in file.');
            }
        } catch (err) {
            toast.error(err?.message || 'Failed to parse spreadsheet file.');
        }
    };

    const handleConfirmImport = async () => {
        if (importRows.length === 0) return;
        if (isSuperAdmin && (scopedCustomerId === 'All' || scopedCustomerId === '__unassigned__')) {
            toast.error('Please select a specific Customer Workspace in the filter before importing contacts.');
            return;
        }
        setIsImporting(true);
        try {
            const res = await bulkImportContacts(importRows, scopedCustomerId);
            toast.success(`Imported ${res?.imported ?? 0}, updated ${res?.updated ?? 0} contact(s).`);
            setImportModalOpen(false);
            setImportRows([]);
        } catch (err) {
            toast.error(err?.message || 'Contact import failed.');
        } finally {
            setIsImporting(false);
        }
    };

    return (
        <div className="min-h-full text-[#182B36] p-3 sm:p-6 md:p-8 relative w-full min-w-0">
            <div className="w-full max-w-[1500px] mx-auto flex flex-col min-w-0">
                {/* Header */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4 mb-4 sm:mb-6">
                    <div className="min-w-0">
                        <h1 className="text-[24px] sm:text-[30px] font-extrabold text-[#182B36] tracking-tight">Contacts</h1>
                        <p className="text-xs sm:text-[13px] font-semibold text-[#486581] mt-0.5">
                            {isAgent
                                ? `${selectedAccount?.companyName || 'Workspace'} — My Assigned Contacts (Read-Only)`
                                : isCustomerAdmin && selectedAccount?.companyName
                                ? `${selectedAccount.companyName} customer contact directory`
                                : 'Unified multi-channel CRM contact directory'}
                        </p>
                    </div>
                    {!isAgent && (
                        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto shrink-0">
                            <button
                                type="button"
                                onClick={openCreateContactModal}
                                className="glass-btn-primary px-4 py-2.5 rounded-xl text-xs font-bold uppercase tracking-wider inline-flex items-center justify-center gap-2 shadow-sm"
                            >
                                <Plus size={15} />
                                <span>Add Contact</span>
                            </button>
                            <button
                                type="button"
                                onClick={() => { setImportRows([]); setImportModalOpen(true); }}
                                className="glass-btn-secondary px-4 py-2.5 rounded-xl text-xs font-bold uppercase tracking-wider inline-flex items-center justify-center gap-2 shadow-sm"
                            >
                                <Upload size={15} />
                                <span>Import CSV</span>
                            </button>
                            <button
                                type="button"
                                onClick={handleExportContacts}
                                className="glass-btn-secondary px-4 py-2.5 rounded-xl text-xs font-bold uppercase tracking-wider inline-flex items-center justify-center gap-2 shadow-sm"
                            >
                                <Download size={15} />
                                <span>Export</span>
                            </button>
                        </div>
                    )}
                </div>

                {/* Toolbar */}
                <div className="glass-panel relative z-20 rounded-2xl p-3 sm:p-5 mb-4 sm:mb-5 space-y-3 w-full min-w-0">
                    <div className="flex flex-col md:flex-row justify-between md:items-center gap-2.5 sm:gap-3">
                        <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2 sm:gap-2.5 w-full md:w-auto min-w-0">
                            <div className="relative w-full sm:w-auto sm:flex-none">
                                <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#627D98]" size={16} />
                                <input
                                    type="text"
                                    aria-label="Search contacts"
                                    value={searchQuery}
                                    onChange={(e) => {
                                        setSearchQuery(e.target.value);
                                        setCurrentPage(1);
                                    }}
                                    placeholder="Search name, phone, email..."
                                    className="glass-input rounded-xl pl-10 pr-4 py-2 text-sm text-[#182B36] w-full sm:w-[260px]"
                                />
                            </div>

                            <div className="flex flex-wrap items-center justify-between sm:justify-start gap-2 w-full sm:w-auto min-w-0">
                                <div className="flex flex-wrap items-center gap-2 min-w-0">
                                    <button
                                        type="button"
                                        onClick={() => setShowFilters((prev) => !prev)}
                                        className={`px-3 sm:px-4 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 sm:gap-2 shadow-sm ${
                                            showFilters
                                                ? 'bg-[#0085F5] text-white'
                                                : 'glass-btn-secondary text-[#182B36]'
                                        }`}
                                    >
                                        <Filter size={15} />
                                        <span>Filter</span>
                                    </button>

                                    <div ref={columnsMenuRef} className="relative">
                                        <button
                                            type="button"
                                            onClick={() => setShowColumnsMenu((prev) => !prev)}
                                            className={`px-3 sm:px-4 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 sm:gap-2 shadow-sm ${
                                                showColumnsMenu
                                                    ? 'bg-[#0085F5] text-white'
                                                    : 'glass-btn-secondary text-[#182B36]'
                                            }`}
                                        >
                                            <Columns size={15} />
                                            <span>Columns</span>
                                        </button>

                                        {showColumnsMenu && (
                                            <div className="absolute right-0 sm:left-0 mt-2 w-56 max-w-[calc(100vw-32px)] glass-modal-dialog border border-white/90 shadow-2xl p-4 z-30 space-y-2.5">
                                                <p className="text-[10px] font-black uppercase tracking-widest text-[#486581]">
                                                    Visible Columns
                                                </p>
                                                {[
                                                    { key: 'channels', label: 'Channels' },
                                                    { key: 'contactDetails', label: 'Contact Details' },
                                                    { key: 'label', label: 'Label' },
                                                    { key: 'lastContacted', label: 'Last Contacted' },
                                                ].map((col) => (
                                                    <label key={col.key} className="flex items-center gap-2.5 text-xs font-semibold text-[#182B36] cursor-pointer py-1 hover:text-[#0085F5]">
                                                        <input
                                                            type="checkbox"
                                                            checked={visibleCols[col.key]}
                                                            onChange={() => toggleColumn(col.key)}
                                                            className="accent-[#0085F5] rounded"
                                                        />
                                                        <span>{col.label}</span>
                                                    </label>
                                                ))}
                                            </div>
                                        )}
                                    </div>
                                </div>

                                <div className="flex md:hidden items-center gap-1.5 ml-auto shrink-0">
                                    <span className="text-xs font-bold text-[#486581]">Rows:</span>
                                    <select
                                        aria-label="Contacts per page mobile"
                                        value={pageSize}
                                        onChange={(e) => {
                                            setPageSize(Number(e.target.value));
                                            setCurrentPage(1);
                                        }}
                                        className="glass-input rounded-xl px-2.5 py-1.5 text-xs font-bold text-[#182B36] cursor-pointer"
                                    >
                                        <option value={5}>5</option>
                                        <option value={10}>10</option>
                                        <option value={20}>20</option>
                                        <option value={50}>50</option>
                                        <option value={100}>100</option>
                                    </select>
                                </div>
                            </div>
                        </div>

                        <div className="hidden md:flex items-center justify-end gap-2 shrink-0">
                            <span className="text-xs font-bold text-[#486581]">Rows:</span>
                            <select
                                aria-label="Contacts per page"
                                value={pageSize}
                                onChange={(e) => {
                                    setPageSize(Number(e.target.value));
                                    setCurrentPage(1);
                                }}
                                className="glass-input rounded-xl px-3 py-1.5 text-xs font-bold text-[#182B36] cursor-pointer"
                            >
                                <option value={5}>5</option>
                                <option value={10}>10</option>
                                <option value={20}>20</option>
                                <option value={50}>50</option>
                                <option value={100}>100</option>
                            </select>
                        </div>
                    </div>

                    {/* Expandable Filters Bar */}
                    {showFilters && (
                        <div className="pt-3 border-t border-sky-100/70 grid grid-cols-1 sm:grid-cols-3 gap-3">
                            {isSuperAdmin && (
                                <select
                                    aria-label="Filter contacts by customer"
                                    value={customerFilter}
                                    onChange={(e) => {
                                        setCustomerFilter(e.target.value);
                                        setCurrentPage(1);
                                    }}
                                    className="glass-input rounded-xl px-3 py-2 text-xs font-semibold text-[#182B36]"
                                >
                                    <option value="All">All Customers</option>
                                    {customers.map((cust) => (
                                        <option key={cust.id} value={cust.id}>
                                            {cust.companyName}
                                        </option>
                                    ))}
                                </select>
                            )}

                            <select
                                aria-label="Filter contacts by channel"
                                value={channelFilter}
                                onChange={(e) => {
                                    setChannelFilter(e.target.value);
                                    setCurrentPage(1);
                                }}
                                className="glass-input rounded-xl px-3 py-2 text-xs font-semibold text-[#182B36]"
                            >
                                {channelOptions.map((ch) => (
                                    <option key={ch} value={ch}>
                                        {ch === 'All' ? 'All Channels' : ch}
                                    </option>
                                ))}
                            </select>

                            <select
                                aria-label="Filter contacts by label"
                                value={labelFilter}
                                onChange={(e) => {
                                    setLabelFilter(e.target.value);
                                    setCurrentPage(1);
                                }}
                                className="glass-input rounded-xl px-3 py-2 text-xs font-semibold text-[#182B36]"
                            >
                                {labelOptions.map((lb) => (
                                    <option key={lb} value={lb}>
                                        {lb === 'All' ? 'All Labels' : lb}
                                    </option>
                                ))}
                            </select>
                        </div>
                    )}
                </div>

                {/* Mobile Independent Glassmorphism Contact Cards (< md) */}
                <div className="md:hidden mb-4 w-full min-w-0">
                    <div className="flex flex-col gap-3">
                        {paginatedContacts.length === 0 ? (
                            <div className="glass-card rounded-2xl px-4 py-8 text-center text-sm font-medium text-[#627D98] ring-1 ring-white/75">
                                No contacts match the current search or filters.
                            </div>
                        ) : (
                            paginatedContacts.map((contact) => {
                                const badge = CHANNEL_BADGES[contact.channel] || {
                                    bg: 'bg-indigo-500/12 text-indigo-700 border-indigo-500/25',
                                    short: (contact.channel || 'C').charAt(0).toUpperCase(),
                                };
                                return (
                                    <div
                                        key={contact.id}
                                        className="glass-card rounded-2xl p-3 flex flex-col gap-2 min-w-0 ring-1 ring-white/75"
                                    >
                                        {/* Top Row: Avatar + Name (left) & Source Badge (right) */}
                                        <div className="flex items-center justify-between gap-2 min-w-0">
                                            <div className="flex items-center gap-2.5 min-w-0 flex-1">
                                                <div className="w-9 h-9 rounded-full bg-sky-100 border border-white/90 flex items-center justify-center text-xs font-black text-[#0085F5] shadow-sm shrink-0">
                                                    {(contact.name || 'C').charAt(0).toUpperCase()}
                                                </div>
                                                <div className="min-w-0 flex-1">
                                                    <div className="text-[13.5px] font-bold leading-tight text-[#102536] truncate">
                                                        {contact.name}
                                                    </div>
                                                    {isSuperAdmin && contact.companyName && (
                                                        <div className="text-[11px] font-medium leading-tight text-[#486581] truncate mt-0.5">
                                                            {contact.companyName}
                                                        </div>
                                                    )}
                                                </div>
                                            </div>
                                            {visibleCols.channels && (
                                                <span className={`inline-flex items-center justify-center h-[24px] px-2.5 rounded-full text-[11px] leading-none font-bold border whitespace-nowrap shrink-0 ${badge.bg}`}>
                                                    {contact.channel}
                                                </span>
                                            )}
                                        </div>

                                        {/* Contact Details: Phone & Email */}
                                        {visibleCols.contactDetails && (
                                            <div className="space-y-0.5 min-w-0">
                                                <div className="text-[12.5px] font-semibold font-mono leading-tight text-[#182B36] truncate">
                                                    {contact.phone || 'Not available'}
                                                </div>
                                                <div className="text-[11.5px] leading-tight text-[#627D98] truncate">
                                                    {contact.email || 'Not available'}
                                                </div>
                                            </div>
                                        )}

                                        {/* Bottom Row: Lead Status & Timestamp (left) + View Button (right) */}
                                        <div className="flex items-center justify-between gap-2 pt-0.5 min-w-0">
                                            <div className="flex items-center flex-wrap gap-2 min-w-0 flex-1">
                                                {visibleCols.label && (
                                                    <span className="inline-flex items-center justify-center h-[26px] px-2.5 rounded-lg text-[11px] leading-none font-bold glass-pill text-[#102536] whitespace-nowrap shrink-0">
                                                        {contact.label || 'Not available'}
                                                    </span>
                                                )}
                                                {visibleCols.lastContacted && (
                                                    <span className="text-[11px] font-medium text-[#486581] whitespace-nowrap shrink-0">
                                                        {contact.lastContacted}
                                                    </span>
                                                )}
                                            </div>
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    setSelectedContact(contact);
                                                    setActiveTab('Profile');
                                                }}
                                                aria-label={`View ${contact.name}`}
                                                title="View Contact"
                                                className="glass-btn-secondary h-[32px] w-[32px] rounded-xl text-xs font-bold transition-all inline-flex items-center justify-center shadow-sm shrink-0"
                                            >
                                                <Eye size={14} />
                                            </button>
                                        </div>
                                    </div>
                                );
                            })
                        )}
                    </div>

                    {/* Compact Mobile Pagination */}
                    <div className="glass-card rounded-2xl px-3 py-2.5 mt-3 flex items-center justify-between gap-2 text-xs font-bold text-[#486581] ring-1 ring-white/75">
                        <div className="whitespace-nowrap">
                            {filteredContacts.length} {filteredContacts.length === 1 ? 'contact' : 'contacts'}
                        </div>
                        <div className="flex items-center gap-2">
                            <span className="tabular-nums whitespace-nowrap">
                                {safePage} / {totalPages}
                            </span>
                            <div className="flex gap-1">
                                <button
                                    type="button"
                                    disabled={safePage <= 1}
                                    onClick={() => setCurrentPage(1)}
                                    aria-label="First page"
                                    className="w-7 h-7 rounded-lg glass-pill text-[#182B36] hover:bg-white disabled:opacity-30 shadow-sm inline-flex items-center justify-center"
                                >
                                    <ChevronsLeft size={14} />
                                </button>
                                <button
                                    type="button"
                                    disabled={safePage <= 1}
                                    onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                                    aria-label="Previous page"
                                    className="w-7 h-7 rounded-lg glass-pill text-[#182B36] hover:bg-white disabled:opacity-30 shadow-sm inline-flex items-center justify-center"
                                >
                                    <ChevronLeft size={14} />
                                </button>
                                <button
                                    type="button"
                                    disabled={safePage >= totalPages}
                                    onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                                    aria-label="Next page"
                                    className="w-7 h-7 rounded-lg glass-pill text-[#182B36] hover:bg-white disabled:opacity-30 shadow-sm inline-flex items-center justify-center"
                                >
                                    <ChevronRight size={14} />
                                </button>
                                <button
                                    type="button"
                                    disabled={safePage >= totalPages}
                                    onClick={() => setCurrentPage(totalPages)}
                                    aria-label="Last page"
                                    className="w-7 h-7 rounded-lg glass-pill text-[#182B36] hover:bg-white disabled:opacity-30 shadow-sm inline-flex items-center justify-center"
                                >
                                    <ChevronsRight size={14} />
                                </button>
                            </div>
                        </div>
                    </div>
                </div>

                {/* Contacts Table (Desktop & Tablet >= md) */}
                <div className="hidden md:block glass-panel rounded-2xl overflow-hidden mb-5 w-full min-w-0">
                    {/* Desktop & Tablet Table View (>= md) */}
                    <div className="hidden md:block w-full max-w-full overflow-x-auto touch-pan-x" style={{ WebkitOverflowScrolling: 'touch' }}>
                        <table className="w-full min-w-[760px] text-left text-sm whitespace-nowrap">
                            <thead className="bg-[#EEF7FE]/90 text-[#486581] font-bold border-b border-sky-100 sticky top-0 z-10">
                                <tr>
                                    <th className="px-3.5 py-3 sm:px-6 sm:py-4 w-12 sm:w-16 text-[11px] font-black uppercase tracking-wider">#</th>
                                    <th className="px-3.5 py-3 sm:px-6 sm:py-4 text-[11px] font-black uppercase tracking-wider">Full Name</th>
                                    {visibleCols.channels && <th className="px-3.5 py-3 sm:px-6 sm:py-4 text-center text-[11px] font-black uppercase tracking-wider">Channels</th>}
                                    {visibleCols.contactDetails && <th className="px-3.5 py-3 sm:px-6 sm:py-4 text-[11px] font-black uppercase tracking-wider">Contact Details</th>}
                                    {visibleCols.label && <th className="px-3.5 py-3 sm:px-6 sm:py-4 text-[11px] font-black uppercase tracking-wider">Label</th>}
                                    {visibleCols.lastContacted && <th className="px-3.5 py-3 sm:px-6 sm:py-4 text-[11px] font-black uppercase tracking-wider">Last Contacted</th>}
                                    <th className="px-3.5 py-3 sm:px-6 sm:py-4 text-right text-[11px] font-black uppercase tracking-wider">Actions</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-sky-100/50">
                                {channelFilter === 'Telegram' && loadingTelegramSubscribers ? (
                                    <tr>
                                        <td colSpan={7} className="px-6 py-12 text-center text-sm font-medium text-[#627D98]">
                                            Loading Telegram subscribers...
                                        </td>
                                    </tr>
                                ) : paginatedContacts.length === 0 ? (
                                    <tr>
                                        <td colSpan={7} className="px-6 py-12 text-center text-sm font-medium text-[#627D98]">
                                            {channelFilter === 'Telegram'
                                                ? 'No opted-in Telegram subscribers found yet. Share your bot link so users can send /start.'
                                                : 'No contacts match the current search or filters.'}
                                        </td>
                                    </tr>
                                ) : (
                                    paginatedContacts.map((contact, index) => {
                                        const badge = CHANNEL_BADGES[contact.channel] || {
                                            bg: 'bg-indigo-500/12 text-indigo-700 border-indigo-500/25',
                                            short: (contact.channel || 'C').charAt(0).toUpperCase(),
                                        };
                                        return (
                                            <tr key={contact.id} className="hover:bg-white/60 transition-colors group">
                                                <td className="px-3.5 py-3 sm:px-6 sm:py-4 text-xs font-bold text-[#627D98]">
                                                    {(safePage - 1) * pageSize + index + 1}
                                                </td>
                                                <td className="px-3.5 py-3 sm:px-6 sm:py-4 font-medium">
                                                    <div className="flex items-center gap-2.5 sm:gap-3">
                                                        <div className="w-8 h-8 rounded-full bg-sky-100 border border-white/90 flex items-center justify-center text-xs font-black text-[#0085F5] shadow-sm shrink-0">
                                                            {(contact.name || 'C').charAt(0).toUpperCase()}
                                                        </div>
                                                        <div>
                                                            <p className="text-[#182B36] font-bold">{contact.name}</p>
                                                            {isSuperAdmin && contact.companyName && (
                                                                <p className="text-[11px] font-semibold text-[#486581]">{contact.companyName}</p>
                                                            )}
                                                        </div>
                                                    </div>
                                                </td>
                                                {visibleCols.channels && (
                                                    <td className="px-3.5 py-3 sm:px-6 sm:py-4 text-center">
                                                        <span className={`inline-flex items-center justify-center px-3 py-1 rounded-full text-xs font-bold border ${badge.bg}`}>
                                                            {contact.channel}
                                                        </span>
                                                    </td>
                                                )}
                                                {visibleCols.contactDetails && (
                                                    <td className="px-3.5 py-3 sm:px-6 sm:py-4">
                                                        <div className="text-xs font-semibold text-[#182B36]">{contact.phone || 'Not available'}</div>
                                                        <div className="text-xs text-[#627D98]">{contact.email || 'Not available'}</div>
                                                    </td>
                                                )}
                                                {visibleCols.label && (
                                                    <td className="px-3.5 py-3 sm:px-6 sm:py-4">
                                                        <span className="px-2.5 py-1 rounded-lg text-xs font-bold glass-pill text-[#182B36]">
                                                            {contact.label || 'Not available'}
                                                        </span>
                                                    </td>
                                                )}
                                                {visibleCols.lastContacted && (
                                                    <td className="px-3.5 py-3 sm:px-6 sm:py-4 text-xs font-medium text-[#486581]">{contact.lastContacted}</td>
                                                )}
                                                <td className="px-3.5 py-3 sm:px-6 sm:py-4 text-right">
                                                    <div className="inline-flex items-center justify-end gap-1.5">
                                                        <button
                                                            type="button"
                                                            onClick={() => {
                                                                setSelectedContact(contact);
                                                                setActiveTab('Profile');
                                                            }}
                                                            aria-label={`View ${contact.name}`}
                                                            title="View Contact"
                                                            className="glass-btn-secondary p-1.5 rounded-xl text-xs font-bold transition-all inline-flex items-center justify-center shadow-sm"
                                                        >
                                                            <Eye size={14} />
                                                        </button>
                                                        {!isAgent && (
                                                            <>
                                                                <button
                                                                    type="button"
                                                                    onClick={() => openEditContactModal(contact)}
                                                                    aria-label={`Edit ${contact.name}`}
                                                                    className="glass-btn-secondary p-1.5 rounded-xl text-xs font-bold transition-all shadow-sm"
                                                                    title="Edit Contact"
                                                                >
                                                                    <Edit3 size={14} />
                                                                </button>
                                                                <button
                                                                    type="button"
                                                                    onClick={() => handleDeleteContact(contact)}
                                                                    aria-label={`Delete ${contact.name}`}
                                                                    className="p-1.5 rounded-xl text-rose-600 bg-rose-50 hover:bg-rose-100 border border-rose-200 transition-all shadow-sm"
                                                                    title="Delete Contact"
                                                                >
                                                                    <Trash2 size={14} />
                                                                </button>
                                                            </>
                                                        )}
                                                    </div>
                                                </td>
                                            </tr>
                                        );
                                    })
                                )}
                            </tbody>
                        </table>
                    </div>

                    {/* Footer Pagination */}
                    <div className="p-4 bg-[#EEF7FE]/60 border-t border-sky-100/70 flex flex-col sm:flex-row justify-between items-center gap-3 text-xs font-bold text-[#486581]">
                        <div>
                            {filteredContacts.length} {filteredContacts.length === 1 ? 'contact' : 'contacts'}
                        </div>
                        <div className="flex items-center gap-3">
                            <span>
                                {safePage} / {totalPages}
                            </span>
                            <div className="flex gap-1.5">
                                <button
                                    type="button"
                                    disabled={safePage <= 1}
                                    onClick={() => setCurrentPage(1)}
                                    aria-label="First page"
                                    className="p-1.5 rounded-lg glass-pill text-[#182B36] hover:bg-white disabled:opacity-30 shadow-sm"
                                >
                                    <ChevronsLeft size={15} />
                                </button>
                                <button
                                    type="button"
                                    disabled={safePage <= 1}
                                    onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                                    aria-label="Previous page"
                                    className="p-1.5 rounded-lg glass-pill text-[#182B36] hover:bg-white disabled:opacity-30 shadow-sm"
                                >
                                    <ChevronLeft size={15} />
                                </button>
                                <button
                                    type="button"
                                    disabled={safePage >= totalPages}
                                    onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                                    aria-label="Next page"
                                    className="p-1.5 rounded-lg glass-pill text-[#182B36] hover:bg-white disabled:opacity-30 shadow-sm"
                                >
                                    <ChevronRight size={15} />
                                </button>
                                <button
                                    type="button"
                                    disabled={safePage >= totalPages}
                                    onClick={() => setCurrentPage(totalPages)}
                                    aria-label="Last page"
                                    className="p-1.5 rounded-lg glass-pill text-[#182B36] hover:bg-white disabled:opacity-30 shadow-sm"
                                >
                                    <ChevronsRight size={15} />
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            </div>

            {/* Contact Detail Modal */}
            {selectedContact && (
                <div
                    role="dialog"
                    aria-modal="true"
                    aria-label="Contact Details"
                    className="fixed inset-0 bg-slate-900/40 backdrop-blur-md z-50 flex items-center justify-center p-3 sm:p-4 animate-in fade-in duration-200"
                >
                    <div className="w-full max-w-[460px] max-h-[90dvh] glass-modal-dialog rounded-2xl flex flex-col overflow-hidden shadow-2xl">
                        {/* Header */}
                        <div className="relative p-6 pb-4 border-b border-sky-100/70">
                            <button
                                type="button"
                                onClick={() => setSelectedContact(null)}
                                aria-label="Close contact details"
                                className="absolute top-4 right-4 p-1.5 glass-pill text-[#486581] hover:text-[#182B36] rounded-xl transition-all shadow-sm"
                            >
                                <X size={16} />
                            </button>
                            <div className="flex items-center gap-4">
                                <div className="w-14 h-14 rounded-full bg-sky-100 border-2 border-white/90 flex items-center justify-center text-xl font-black text-[#0085F5] shadow-md shrink-0">
                                    {(selectedContact.name || 'C').charAt(0).toUpperCase()}
                                </div>
                                <div className="min-w-0">
                                    <h2 className="text-xl font-extrabold text-[#182B36] mb-0.5 truncate">
                                        {selectedContact.name}
                                    </h2>
                                    <p className="text-xs font-semibold text-[#486581]">
                                        Customer since {selectedContact.customerSince || '24 Jun 2026'}
                                    </p>
                                </div>
                            </div>
                        </div>

                        {/* Tabs */}
                        <div className="px-6 pt-3 mb-2">
                            <div className="glass-pill p-1 rounded-xl flex items-center gap-1">
                                {['Profile', 'Orders', 'Activity'].map((tab) => (
                                    <button
                                        key={tab}
                                        type="button"
                                        onClick={() => setActiveTab(tab)}
                                        className={`flex-1 py-2 text-xs font-bold rounded-lg transition-all ${
                                            activeTab === tab
                                                ? 'bg-[#0085F5] text-white shadow-sm'
                                                : 'text-[#486581] hover:text-[#182B36]'
                                        }`}
                                    >
                                        {tab}
                                    </button>
                                ))}
                            </div>
                        </div>

                        {/* Tab Content */}
                        <div className="px-6 py-2 flex-1 max-h-[360px] overflow-y-auto">
                            {activeTab === 'Profile' && (
                                <div className="space-y-0">
                                    <div className="flex items-start gap-4 py-3.5 border-b border-sky-100/70">
                                        <div className="bg-sky-50 p-2 rounded-xl shrink-0 border border-sky-100 text-[#0085F5]">
                                            <MessageSquare size={18} />
                                        </div>
                                        <div>
                                            <p className="text-[11px] font-bold uppercase tracking-wider text-[#486581] mb-0.5">Channel / Source</p>
                                            <p className="text-sm font-bold text-[#182B36]">
                                                {selectedContact.channel} ({selectedContact.source || selectedContact.channel})
                                            </p>
                                        </div>
                                    </div>
                                    <div className="flex items-start gap-4 py-3.5 border-b border-sky-100/70">
                                        <div className="bg-sky-50 p-2 rounded-xl shrink-0 border border-sky-100 text-[#0085F5]">
                                            <Phone size={18} />
                                        </div>
                                        <div>
                                            <p className="text-[11px] font-bold uppercase tracking-wider text-[#486581] mb-0.5">Phone</p>
                                            <p className="text-sm font-bold text-[#182B36]">
                                                {selectedContact.phone || 'Not available'}
                                            </p>
                                        </div>
                                    </div>
                                    <div className="flex items-start gap-4 py-3.5 border-b border-sky-100/70">
                                        <div className="bg-sky-50 p-2 rounded-xl shrink-0 border border-sky-100 text-[#0085F5]">
                                            <Mail size={18} />
                                        </div>
                                        <div>
                                            <p className="text-[11px] font-bold uppercase tracking-wider text-[#486581] mb-0.5">Email</p>
                                            <p className="text-sm font-bold text-[#182B36]">
                                                {selectedContact.email || 'Not available'}
                                            </p>
                                        </div>
                                    </div>
                                    <div className="flex items-start gap-4 py-3.5 border-b border-sky-100/70">
                                        <div className="bg-sky-50 p-2 rounded-xl shrink-0 border border-sky-100 text-[#0085F5]">
                                            <Tag size={18} />
                                        </div>
                                        <div>
                                            <p className="text-[11px] font-bold uppercase tracking-wider text-[#486581] mb-0.5">Labels</p>
                                            <p className="text-sm font-bold text-[#182B36]">
                                                {selectedContact.label || 'Not available'}
                                            </p>
                                        </div>
                                    </div>
                                    <div className="flex items-start gap-4 py-3.5 border-b border-sky-100/70">
                                        <div className="bg-sky-50 p-2 rounded-xl shrink-0 border border-sky-100 text-[#0085F5]">
                                            <Building2 size={18} />
                                        </div>
                                        <div>
                                            <p className="text-[11px] font-bold uppercase tracking-wider text-[#486581] mb-0.5">Customer Workspace</p>
                                            <p className="text-sm font-bold text-[#182B36]">
                                                {selectedContact.companyName || 'Apex Digital Solutions'}
                                            </p>
                                        </div>
                                    </div>
                                    <div className="flex items-start gap-4 py-3.5">
                                        <div className="bg-sky-50 p-2 rounded-xl shrink-0 border border-sky-100 text-[#0085F5]">
                                            <Calendar size={18} />
                                        </div>
                                        <div>
                                            <p className="text-[11px] font-bold uppercase tracking-wider text-[#486581] mb-0.5">Last Contacted</p>
                                            <p className="text-sm font-bold text-[#182B36]">
                                                {selectedContact.lastContacted || 'Recently'}
                                            </p>
                                        </div>
                                    </div>
                                </div>
                            )}

                            {activeTab === 'Orders' && (
                                <div className="py-3 space-y-3">
                                    {(selectedContact.orders || []).length === 0 ? (
                                        <div className="p-6 rounded-2xl glass-panel-subtle text-center space-y-2">
                                            <ShoppingBag size={24} className="text-[#627D98] mx-auto" />
                                            <p className="text-xs font-semibold text-[#486581]">
                                                No orders recorded for {selectedContact.name} yet.
                                            </p>
                                        </div>
                                    ) : (
                                        selectedContact.orders.map((ord) => (
                                            <div key={ord.id} className="p-4 rounded-xl glass-panel-subtle flex items-center justify-between gap-3">
                                                <div>
                                                    <p className="text-xs font-mono font-bold text-[#0085F5]">{ord.id}</p>
                                                    <p className="text-sm font-bold text-[#182B36]">{ord.item}</p>
                                                    <p className="text-xs text-[#627D98]">{ord.date}</p>
                                                </div>
                                                <div className="text-right shrink-0">
                                                    <p className="text-sm font-black text-emerald-700">{ord.amount}</p>
                                                    <span className="inline-block mt-1 px-2.5 py-0.5 rounded text-[10px] font-bold uppercase bg-emerald-500/12 text-emerald-700 border border-emerald-500/30">
                                                        {ord.status}
                                                    </span>
                                                </div>
                                            </div>
                                        ))
                                    )}
                                </div>
                            )}

                            {activeTab === 'Activity' && (
                                <div className="py-3 space-y-3">
                                    {(selectedContact.activities || []).length === 0 ? (
                                        <div className="p-6 rounded-2xl glass-panel-subtle text-center space-y-2">
                                            <Activity size={24} className="text-[#627D98] mx-auto" />
                                            <p className="text-xs font-semibold text-[#486581]">
                                                No recent timeline activity logged.
                                            </p>
                                        </div>
                                    ) : (
                                        selectedContact.activities.map((act) => (
                                            <div key={act.id} className="p-3.5 rounded-xl glass-panel-subtle space-y-1">
                                                <div className="flex items-center justify-between gap-2">
                                                    <p className="text-xs font-bold text-[#182B36]">{act.title}</p>
                                                    <span className="text-[11px] font-semibold text-[#627D98] shrink-0">{act.time}</span>
                                                </div>
                                                <p className="text-xs text-[#486581] leading-snug">{act.detail}</p>
                                            </div>
                                        ))
                                    )}
                                </div>
                            )}
                        </div>

                        {/* Footer */}
                        <div className="p-6 pt-4 flex items-center gap-3 border-t border-sky-100/70 bg-[#EEF7FE]/50 mt-2">
                            <button
                                type="button"
                                onClick={() => setSelectedContact(null)}
                                className="flex-1 py-2.5 px-4 glass-btn-secondary font-bold rounded-xl transition-all text-xs uppercase tracking-wider"
                            >
                                Close
                            </button>
                            <button
                                type="button"
                                onClick={() => {
                                    openOrCreateConversationForLead({
                                        name: selectedContact.name,
                                        phone: selectedContact.phone,
                                        customerId: selectedContact.customerId,
                                        assigned_to: selectedContact.assigned_to,
                                        source: selectedContact.channel,
                                        consentStatus: selectedContact.consentStatus,
                                    });
                                    setSelectedContact(null);
                                    navigate(roleInboxPath);
                                }}
                                className="flex-1 py-2.5 px-4 glass-btn-primary font-bold rounded-xl transition-all text-xs uppercase tracking-wider shadow-md"
                            >
                                View Inbox
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* Add / Edit Contact Modal */}
            {contactFormOpen && (
                <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-md z-50 flex items-center justify-center p-4">
                    <form onSubmit={handleSaveContact} className="w-full max-w-md glass-modal-dialog rounded-2xl p-6 space-y-4 shadow-2xl">
                        <div className="flex items-center justify-between border-b border-sky-100/70 pb-3">
                            <h2 className="text-lg font-extrabold text-[#182B36]">
                                {editingContact ? 'Edit Contact' : 'Add New Contact'}
                            </h2>
                            <button type="button" onClick={() => setContactFormOpen(false)} className="p-1 text-[#486581] hover:text-[#182B36]">
                                <X size={18} />
                            </button>
                        </div>
                        <div className="space-y-3 text-xs">
                            <div>
                                <label className="font-bold text-[#486581] block mb-1">Full Name *</label>
                                <input type="text" required value={contactForm.name} onChange={(e) => setContactForm((p) => ({ ...p, name: e.target.value }))} className="glass-input w-full rounded-xl px-3 py-2 text-sm text-[#182B36]" />
                            </div>
                            <div>
                                <label className="font-bold text-[#486581] block mb-1">WhatsApp / Phone *</label>
                                <input type="text" required placeholder="+919876543210" value={contactForm.phone} onChange={(e) => setContactForm((p) => ({ ...p, phone: e.target.value }))} className="glass-input w-full rounded-xl px-3 py-2 text-sm text-[#182B36]" />
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                <div>
                                    <label className="font-bold text-[#486581] block mb-1">Email</label>
                                    <input type="email" value={contactForm.email} onChange={(e) => setContactForm((p) => ({ ...p, email: e.target.value }))} className="glass-input w-full rounded-xl px-3 py-2 text-sm text-[#182B36]" />
                                </div>
                                <div>
                                    <label className="font-bold text-[#486581] block mb-1">Date of Birth</label>
                                    <input type="date" value={contactForm.dateOfBirth} onChange={(e) => setContactForm((p) => ({ ...p, dateOfBirth: e.target.value }))} className="glass-input w-full rounded-xl px-3 py-2 text-sm text-[#182B36]" />
                                </div>
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                <div>
                                    <label className="font-bold text-[#486581] block mb-1">Company</label>
                                    <input type="text" value={contactForm.companyName} onChange={(e) => setContactForm((p) => ({ ...p, companyName: e.target.value }))} className="glass-input w-full rounded-xl px-3 py-2 text-sm text-[#182B36]" />
                                </div>
                                <div>
                                    <label className="font-bold text-[#486581] block mb-1">Label / Tag</label>
                                    <input type="text" placeholder="VIP, Lead, Customer" value={contactForm.label} onChange={(e) => setContactForm((p) => ({ ...p, label: e.target.value }))} className="glass-input w-full rounded-xl px-3 py-2 text-sm text-[#182B36]" />
                                </div>
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                <div>
                                    <label className="font-bold text-[#486581] block mb-1">Source</label>
                                    <input type="text" placeholder="Manual, WhatsApp, Website" value={contactForm.source || ''} onChange={(e) => setContactForm((p) => ({ ...p, source: e.target.value }))} className="glass-input w-full rounded-xl px-3 py-2 text-sm text-[#182B36]" />
                                </div>
                                <div>
                                    <label className="font-bold text-[#486581] block mb-1">Consent Status</label>
                                    <select value={contactForm.consentStatus || 'Opted In'} onChange={(e) => setContactForm((p) => ({ ...p, consentStatus: e.target.value }))} className="glass-input w-full rounded-xl px-3 py-2 text-sm text-[#182B36]">
                                        <option value="Opted In">Opted In</option>
                                        <option value="Consent Pending">Consent Pending</option>
                                        <option value="Opted Out">Opted Out</option>
                                    </select>
                                </div>
                            </div>
                        </div>
                        <div className="flex items-center justify-end gap-2 pt-2 border-t border-sky-100/70">
                            <button type="button" onClick={() => setContactFormOpen(false)} className="glass-btn-secondary px-4 py-2 rounded-xl text-xs font-bold">Cancel</button>
                            <button type="submit" disabled={isSavingContact} className="glass-btn-primary px-5 py-2 rounded-xl text-xs font-bold disabled:opacity-50">
                                {isSavingContact ? 'Saving...' : 'Save Contact'}
                            </button>
                        </div>
                    </form>
                </div>
            )}

            {/* Import Contacts CSV Modal */}
            {importModalOpen && (
                <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-md z-50 flex items-center justify-center p-4">
                    <div className="w-full max-w-lg glass-modal-dialog rounded-2xl p-6 space-y-4 shadow-2xl">
                        <div className="flex items-center justify-between border-b border-sky-100/70 pb-3">
                            <h2 className="text-lg font-extrabold text-[#182B36]">Import Contacts (CSV / Excel)</h2>
                            <button type="button" onClick={() => setImportModalOpen(false)} className="p-1 text-[#486581] hover:text-[#182B36]">
                                <X size={18} />
                            </button>
                        </div>
                        <p className="text-xs text-[#486581]">
                            Upload a CSV or Excel file (.csv, .xlsx, .xls) with columns: <span className="font-bold text-[#182B36]">Name, Phone, Email, Company, Label, DOB</span> (Phone is required).
                        </p>
                        <input
                            type="file"
                            accept=".csv,.xlsx,.xls,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel"
                            onChange={handleCsvFileChange}
                            className="block w-full text-xs text-[#182B36] file:mr-3 file:py-2 file:px-4 file:rounded-xl file:border-0 file:text-xs file:font-bold file:bg-[#0085F5] file:text-white hover:file:bg-[#0072D6]"
                        />
                        {importRows.length > 0 && (
                            <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 font-semibold">
                                Ready to import {importRows.length} valid contact(s). Duplicate phones in this workspace will be updated automatically.
                            </div>
                        )}
                        <div className="flex items-center justify-end gap-2 pt-2 border-t border-sky-100/70">
                            <button type="button" onClick={() => setImportModalOpen(false)} className="glass-btn-secondary px-4 py-2 rounded-xl text-xs font-bold">Cancel</button>
                            <button
                                type="button"
                                disabled={importRows.length === 0 || isImporting}
                                onClick={handleConfirmImport}
                                className="glass-btn-primary px-5 py-2 rounded-xl text-xs font-bold disabled:opacity-50"
                            >
                                {isImporting ? 'Importing...' : `Import ${importRows.length || ''} Contacts`}
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};

export default Contacts;
