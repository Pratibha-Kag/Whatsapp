import React, { useState, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { X, UploadCloud, FileSpreadsheet, AlertCircle, CheckCircle2 } from 'lucide-react';
import { parseSpreadsheetFile } from '../../lib/spreadsheetParser';
import { toast } from '../ui/Toast';

const LEAD_FIELDS = [
    { key: 'name', label: 'Full Name', required: true },
    { key: 'phone', label: 'Phone Number', required: true },
    { key: 'email', label: 'Email' },
    { key: 'companyName', label: 'Company Name' },
    { key: 'stage', label: 'Stage' },
    { key: 'notes', label: 'Notes' },
];

const SOURCE_OPTIONS = ['CSV Import', 'Excel Import', 'Manual', 'Website', 'Google Sheets', 'Meta Ads', 'Google Ads'];

const DUPLICATE_STRATEGIES = [
    { value: 'skip', label: 'Skip duplicates (keep existing)' },
    { value: 'merge', label: 'Merge & preserve original attribution' },
    { value: 'update', label: 'Update existing lead fields' },
];

const autoDetectColumn = (headers, fieldKey) => {
    const lower = headers.map((h) => String(h || '').trim().toLowerCase());
    const aliases = {
        name: ['name', 'full name', 'fullname', 'lead name', 'contact name', 'customer name'],
        phone: ['phone', 'mobile', 'phone number', 'mobile number', 'whatsapp', 'tel', 'contact'],
        email: ['email', 'email address', 'e-mail', 'mail'],
        companyName: ['company', 'company name', 'organization', 'business', 'business name'],
        stage: ['stage', 'status', 'lead status', 'pipeline stage'],
        notes: ['notes', 'note', 'remarks', 'comment', 'comments', 'description'],
    };
    const candidates = aliases[fieldKey] || [fieldKey];
    for (const candidate of candidates) {
        const idx = lower.indexOf(candidate);
        if (idx !== -1) return headers[idx];
    }
    for (const candidate of candidates) {
        const idx = lower.findIndex((h) => h.includes(candidate));
        if (idx !== -1) return headers[idx];
    }
    return '';
};

const LeadImportModal = ({ isOpen, onClose, onImport }) => {
    const [fileName, setFileName] = useState('');
    const [fileType, setFileType] = useState('csv');
    const [headers, setHeaders] = useState([]);
    const [rows, setRows] = useState([]);
    const [mapping, setMapping] = useState({ name: '', phone: '', email: '', companyName: '', stage: '', notes: '' });
    const [source, setSource] = useState('CSV Import');
    const [duplicateStrategy, setDuplicateStrategy] = useState('skip');
    const [error, setError] = useState('');
    const [isImporting, setIsImporting] = useState(false);

    const resetState = () => {
        setFileName('');
        setFileType('csv');
        setHeaders([]);
        setRows([]);
        setMapping({ name: '', phone: '', email: '', companyName: '', stage: '', notes: '' });
        setSource('CSV Import');
        setDuplicateStrategy('skip');
        setError('');
        setIsImporting(false);
    };

    const handleClose = () => {
        resetState();
        onClose();
    };

    const handleFileChange = async (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        setError('');
        try {
            const parsed = await parseSpreadsheetFile(file);
            setFileName(file.name);
            setFileType(parsed.fileType || 'csv');
            setSource(parsed.fileType === 'excel' ? 'Excel Import' : 'CSV Import');
            setHeaders(parsed.headers);
            setRows(parsed.rows);
            setMapping({
                name: autoDetectColumn(parsed.headers, 'name'),
                phone: autoDetectColumn(parsed.headers, 'phone'),
                email: autoDetectColumn(parsed.headers, 'email'),
                companyName: autoDetectColumn(parsed.headers, 'companyName'),
                stage: autoDetectColumn(parsed.headers, 'stage'),
                notes: autoDetectColumn(parsed.headers, 'notes'),
            });
        } catch (err) {
            setError(err.message || 'Failed to parse spreadsheet file.');
        }
    };

    const mappedRows = useMemo(() => {
        if (!headers.length || !rows.length || !mapping.name || !mapping.phone) return [];
        const idxMap = Object.fromEntries(
            Object.entries(mapping).map(([k, col]) => [k, col ? headers.indexOf(col) : -1])
        );
        return rows
            .map((row) => ({
                name: idxMap.name >= 0 ? String(row[idxMap.name] || '').trim() : '',
                phone: idxMap.phone >= 0 ? String(row[idxMap.phone] || '').trim() : '',
                email: idxMap.email >= 0 ? String(row[idxMap.email] || '').trim() : '',
                companyName: idxMap.companyName >= 0 ? String(row[idxMap.companyName] || '').trim() : '',
                stage: idxMap.stage >= 0 ? String(row[idxMap.stage] || '').trim() : 'New',
                notes: idxMap.notes >= 0 ? String(row[idxMap.notes] || '').trim() : '',
            }))
            .filter((r) => r.name || r.phone);
    }, [headers, rows, mapping]);

    const handleSubmit = async (e) => {
        e.preventDefault();
        if (!mapping.name || !mapping.phone) {
            setError('Please map both Name and Phone columns.');
            return;
        }
        const validRows = mappedRows.filter((r) => r.name && r.phone);
        if (validRows.length === 0) {
            setError('No valid rows found with both Name and Phone.');
            return;
        }
        setIsImporting(true);
        setError('');
        try {
            const summary = await onImport(validRows, { source, duplicateStrategy });
            const msg = `Imported ${summary?.imported ?? 0}, updated ${summary?.updated ?? 0}, merged ${summary?.merged ?? 0}, skipped ${summary?.skipped ?? 0}.`;
            toast.success(msg);
            handleClose();
        } catch (err) {
            setError(err.message || 'Failed to import leads.');
        } finally {
            setIsImporting(false);
        }
    };

    if (!isOpen) return null;

    return createPortal(
        <div className="fixed inset-0 z-[10000] flex items-center justify-center p-4 bg-black/75 backdrop-blur-md">
            <div className="w-full max-w-2xl bg-[#0F172A] border border-white/10 rounded-3xl shadow-2xl overflow-hidden text-white">
                <div className="px-6 py-5 border-b border-white/10 flex items-center justify-between">
                    <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-xl bg-emerald-500/15 border border-emerald-500/25 flex items-center justify-center text-emerald-400">
                            <FileSpreadsheet size={20} />
                        </div>
                        <div>
                            <h3 className="text-base font-black tracking-tight">Import Leads (CSV / Excel)</h3>
                            <p className="text-xs text-slate-400">Upload .csv, .xlsx, or .xls to add to the Shared Leads Pool</p>
                        </div>
                    </div>
                    <button
                        type="button"
                        onClick={handleClose}
                        className="p-2 rounded-xl text-slate-400 hover:text-white hover:bg-white/10 transition-colors"
                    >
                        <X size={18} />
                    </button>
                </div>

                <form onSubmit={handleSubmit} className="p-6 space-y-5 max-h-[80vh] overflow-y-auto">
                    <label className="flex flex-col items-center justify-center gap-2 p-6 border-2 border-dashed border-white/15 rounded-2xl bg-white/[0.02] hover:bg-white/[0.04] cursor-pointer transition-colors">
                        <UploadCloud size={26} className="text-emerald-400" />
                        <span className="text-sm font-bold text-slate-200">
                            {fileName ? `${fileName} (${rows.length} rows, ${fileType.toUpperCase()})` : 'Choose a CSV or Excel file (.csv, .xlsx, .xls)'}
                        </span>
                        <input
                            type="file"
                            accept=".csv,.xlsx,.xls,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel"
                            onChange={handleFileChange}
                            className="hidden"
                        />
                    </label>

                    {headers.length > 0 && (
                        <>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                <div>
                                    <label className="block text-[11px] font-black uppercase tracking-wider text-slate-400 mb-1.5">
                                        Lead Source
                                    </label>
                                    <select
                                        value={source}
                                        onChange={(e) => setSource(e.target.value)}
                                        className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-white/10 text-sm text-white outline-none focus:border-emerald-500"
                                    >
                                        {SOURCE_OPTIONS.map((opt) => (
                                            <option key={opt} value={opt}>{opt}</option>
                                        ))}
                                    </select>
                                </div>
                                <div>
                                    <label className="block text-[11px] font-black uppercase tracking-wider text-slate-400 mb-1.5">
                                        Duplicate Handling
                                    </label>
                                    <select
                                        value={duplicateStrategy}
                                        onChange={(e) => setDuplicateStrategy(e.target.value)}
                                        className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-white/10 text-sm text-white outline-none focus:border-emerald-500"
                                    >
                                        {DUPLICATE_STRATEGIES.map((s) => (
                                            <option key={s.value} value={s.value}>{s.label}</option>
                                        ))}
                                    </select>
                                </div>
                            </div>

                            <div>
                                <p className="text-[11px] font-black uppercase tracking-wider text-slate-400 mb-2">
                                    Column Mapping
                                </p>
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                    {LEAD_FIELDS.map((field) => (
                                        <div key={field.key}>
                                            <label className="block text-xs font-bold text-slate-300 mb-1">
                                                {field.label} {field.required && <span className="text-rose-400">*</span>}
                                            </label>
                                            <select
                                                value={mapping[field.key]}
                                                onChange={(e) => setMapping((prev) => ({ ...prev, [field.key]: e.target.value }))}
                                                className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-white/10 text-xs text-white outline-none focus:border-emerald-500"
                                            >
                                                <option value="">-- Ignore --</option>
                                                {headers.map((h) => (
                                                    <option key={h} value={h}>{h}</option>
                                                ))}
                                            </select>
                                        </div>
                                    ))}
                                </div>
                            </div>

                            {mappedRows.length > 0 && (
                                <div className="rounded-2xl border border-white/10 bg-slate-900/60 p-3">
                                    <div className="flex items-center justify-between mb-2">
                                        <span className="text-[11px] font-black uppercase tracking-wider text-emerald-400 flex items-center gap-1.5">
                                            <CheckCircle2 size={13} /> Preview ({mappedRows.length} rows ready)
                                        </span>
                                    </div>
                                    <div className="overflow-x-auto">
                                        <table className="w-full text-left text-xs">
                                            <thead>
                                                <tr className="text-slate-400 border-b border-white/10">
                                                    <th className="py-1.5 pr-3">Name</th>
                                                    <th className="py-1.5 pr-3">Phone</th>
                                                    <th className="py-1.5 pr-3">Email</th>
                                                    <th className="py-1.5 pr-3">Company</th>
                                                </tr>
                                            </thead>
                                            <tbody>
                                                {mappedRows.slice(0, 4).map((r, i) => (
                                                    <tr key={i} className="border-b border-white/5 text-slate-200">
                                                        <td className="py-1.5 pr-3 truncate max-w-[140px]">{r.name || '—'}</td>
                                                        <td className="py-1.5 pr-3 font-mono">{r.phone || '—'}</td>
                                                        <td className="py-1.5 pr-3 truncate max-w-[140px]">{r.email || '—'}</td>
                                                        <td className="py-1.5 pr-3 truncate max-w-[120px]">{r.companyName || '—'}</td>
                                                    </tr>
                                                ))}
                                            </tbody>
                                        </table>
                                    </div>
                                </div>
                            )}
                        </>
                    )}

                    {error && (
                        <div className="flex items-center gap-2 p-3 rounded-xl bg-rose-500/10 border border-rose-500/20 text-xs text-rose-300">
                            <AlertCircle size={15} className="shrink-0" />
                            <span>{error}</span>
                        </div>
                    )}

                    <div className="flex items-center justify-end gap-3 pt-2 border-t border-white/10">
                        <button
                            type="button"
                            onClick={handleClose}
                            className="px-4 py-2 rounded-xl border border-white/10 text-xs font-bold text-slate-300 hover:bg-white/5"
                        >
                            Cancel
                        </button>
                        <button
                            type="submit"
                            disabled={isImporting || mappedRows.length === 0}
                            className="px-5 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-600 disabled:opacity-50 text-xs font-black text-white transition-colors"
                        >
                            {isImporting ? 'Importing...' : `Import ${mappedRows.length || ''} Leads`}
                        </button>
                    </div>
                </form>
            </div>
        </div>,
        document.body
    );
};

export default LeadImportModal;

