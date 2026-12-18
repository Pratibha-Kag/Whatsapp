import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { 
    X, Check, ChevronRight, ChevronLeft, Send, Calendar, Clock, 
    Users, FileText, CheckCircle2, Sparkles, AlertCircle, Layers, 
    Upload, UserCheck, ShieldCheck, ArrowRight, Eye, DollarSign
} from 'lucide-react';
import useWhatsAppCampaignStore from '../../../store/useWhatsAppCampaignStore';
import useWhatsAppAudienceStore from '../../../store/useWhatsAppAudienceStore';
import useWhatsAppTemplateStore from '../../../store/useWhatsAppTemplateStore';
import useWhatsAppStore from '../../../store/useWhatsAppStore';
import WhatsAppTemplateSelector from '../templates/WhatsAppTemplateSelector';
import WhatsAppTemplatePreview from '../templates/WhatsAppTemplatePreview';
import CsvCustomerImporter from './CsvCustomerImporter';
import useAppStore from '../../../store/useStore';
import { resolveScopedCustomerId } from '../../../lib/crmUtils';
import { isApiAuthEnabled } from '../../../services/api';
import { toast } from '../../ui/Toast';

function toScheduledIsoWithTimezone(dateStr, timeStr, tzLabel) {
    const match = String(tzLabel || '').match(/GMT([+-])(\d{1,2}):(\d{2})/);
    const offset = match
        ? `${match[1]}${match[2].padStart(2, '0')}:${match[3]}`
        : '+00:00';
    const parsed = new Date(`${dateStr}T${timeStr}:00${offset}`);
    return Number.isNaN(parsed.getTime())
        ? `${dateStr}T${timeStr}:00.000Z`
        : parsed.toISOString();
}

const TIMEZONE_OPTIONS = [
    'GMT+5:30 (IST - India)',
    'GMT+0:00 (UTC / London)',
    'GMT+4:00 (GST - Dubai)',
    'GMT-5:00 (EST - New York)',
    'GMT+8:00 (SGT / HKT)',
    'GMT+1:00 (CET - Berlin/Paris)'
];

const CampaignWizardModal = () => {
    const { 
        isWizardOpen, 
        editingCampaign, 
        closeWizard, 
        createCampaign, 
        updateCampaign,
        estimateCampaignCost,
        sendTestCampaignMessage
    } = useWhatsAppCampaignStore();

    const { audiences, groups } = useWhatsAppAudienceStore();
    const { templates, fetchTemplates, loadingTemplates, templatesError } = useWhatsAppTemplateStore();
    const {
        telegramSubscribersByCustomer,
        loadingTelegramSubscribers,
        fetchTelegramSubscribers,
    } = useWhatsAppStore();
    const { messagePricing, contacts, fetchContacts, role, user, selectedAccount } = useAppStore();
    const scopedCustomerId = resolveScopedCustomerId(role, selectedAccount, 'All', user);
    const templatesFetchInFlightRef = useRef(false);

    // Wizard Step: 1 = Name & Audience, 2 = Template/Message, 3 = Schedule & Launch
    const apiMode = isApiAuthEnabled();
    const [currentStep, setCurrentStep] = useState(1);

    // Form State
    const [channel, setChannel] = useState('WhatsApp'); // 'WhatsApp' | 'Telegram'
    const [name, setName] = useState('');
    const [description, setDescription] = useState('');
    const [type, setType] = useState('Bulk'); // 'Bulk' | 'Manual'
    const [telegramAudienceMode, setTelegramAudienceMode] = useState('SELECTED'); // 'ALL_OPTED_IN' | 'SELECTED'
    const [selectedTelegramChatIds, setSelectedTelegramChatIds] = useState([]);
    const [telegramMessage, setTelegramMessage] = useState('');

    // Step 2: Audience State
    const [audienceSource, setAudienceSource] = useState('CRM_GROUP'); // 'CRM_GROUP' | 'CSV_IMPORT' | 'MANUAL'
    const [selectedGroup, setSelectedGroup] = useState('All Contacts');
    const [manualInput, setManualInput] = useState('');
    const [importedRecipients, setImportedRecipients] = useState([]);
    const [selectedRecipients, setSelectedRecipients] = useState([]);
    const [segmentLabel, setSegmentLabel] = useState('');
    const [segmentChannel, setSegmentChannel] = useState('');
    const [segmentSearch, setSegmentSearch] = useState('');
    const [costEstimate, setCostEstimate] = useState(null);
    const [testPhone, setTestPhone] = useState('');
    const [isSendingTest, setIsSendingTest] = useState(false);

    // Step 3: Template & Variable Mapping State
    const [selectedTemplateId, setSelectedTemplateId] = useState(null);
    const [variableMappings, setVariableMappings] = useState({});

    // Step 4: Schedule State
    const [scheduleType, setScheduleType] = useState('IMMEDIATE'); // 'IMMEDIATE' | 'SCHEDULED'
    const [scheduledDate, setScheduledDate] = useState('');
    const [scheduledTime, setScheduledTime] = useState('10:00');
    const [timezone, setTimezone] = useState('GMT+5:30 (IST - India)');

    // Validation State
    const [errors, setErrors] = useState({});

    // Fetch templates when wizard opens without duplicate concurrent requests
    useEffect(() => {
        if (!isWizardOpen || !apiMode) return;
        if (useWhatsAppTemplateStore.getState().loadingTemplates || templatesFetchInFlightRef.current) return;
        templatesFetchInFlightRef.current = true;
        Promise.resolve(fetchTemplates(scopedCustomerId)).finally(() => {
            templatesFetchInFlightRef.current = false;
        });
    }, [isWizardOpen, apiMode, scopedCustomerId, fetchTemplates]);

    // Fetch Telegram subscribers when wizard is open in Telegram channel mode
    useEffect(() => {
        if (!isWizardOpen || !apiMode || channel !== 'Telegram') return;
        fetchTelegramSubscribers(scopedCustomerId).catch(() => {});
    }, [isWizardOpen, apiMode, channel, scopedCustomerId, fetchTelegramSubscribers]);

    // Populate editing state if editing an existing campaign or reset to clean defaults
    useEffect(() => {
        if (editingCampaign) {
            setChannel(editingCampaign.channel === 'Telegram' ? 'Telegram' : 'WhatsApp');
            setName(editingCampaign.name || '');
            setDescription(editingCampaign.description || '');
            setTelegramMessage(editingCampaign.channel === 'Telegram' ? (editingCampaign.description || '') : '');
            setType(editingCampaign.type || 'Bulk');
            setAudienceSource(editingCampaign.audienceSource || 'CRM_GROUP');
            setSelectedGroup(editingCampaign.audienceGroupName || 'All Contacts');
            setSelectedTemplateId(editingCampaign.templateId || null);

            // Populate variable mappings
            const mappingsObj = {};
            (editingCampaign.variableMappings || []).forEach(m => {
                mappingsObj[m.key] = {
                    source: m.source || 'name',
                    customValue: m.customValue || '',
                    fallback: m.fallback || ''
                };
            });
            setVariableMappings(mappingsObj);

            if (editingCampaign.scheduledFor) {
                setScheduleType('SCHEDULED');
                const [d, t] = editingCampaign.scheduledFor.split('T');
                setScheduledDate(d || '');
                setScheduledTime(t ? t.slice(0, 5) : '10:00');
            } else {
                setScheduleType('IMMEDIATE');
            }
            setTimezone(editingCampaign.timezone || 'GMT+5:30 (IST - India)');
            setSelectedRecipients(editingCampaign.recipients || []);
        } else {
            // Defaults for new campaign
            setChannel('WhatsApp');
            setName('');
            setDescription('');
            setTelegramAudienceMode('SELECTED');
            setSelectedTelegramChatIds([]);
            setTelegramMessage('');
            setType('Bulk');
            setAudienceSource('CRM_GROUP');
            setSelectedGroup('All Contacts');
            setManualInput('');
            setImportedRecipients([]);
            setSelectedTemplateId(null);
            setVariableMappings({});
            setScheduleType('IMMEDIATE');

            const tomorrow = new Date();
            tomorrow.setDate(tomorrow.getDate() + 1);
            setScheduledDate(tomorrow.toISOString().split('T')[0]);
            setScheduledTime('10:00');
            setTimezone('GMT+5:30 (IST - India)');
            setCurrentStep(1);
            setErrors({});
        }
    }, [editingCampaign, isWizardOpen]);

    // Fetch CRM contacts when CONTACTS_FILTER segment is selected
    useEffect(() => {
        if (isWizardOpen && apiMode && audienceSource === 'CONTACTS_FILTER' && contacts.length === 0) {
            fetchContacts().catch(() => {});
        }
    }, [isWizardOpen, apiMode, audienceSource, contacts.length, fetchContacts]);

    // Update selected recipients whenever audience source or store changes
    useEffect(() => {
        if (audienceSource === 'CONTACTS_FILTER') {
            const q = segmentSearch.trim().toLowerCase();
            const matched = (contacts || []).filter((c) => {
                if (c.consentStatus === 'Opted Out' || c.consentStatus === 'Opted_Out') return false;
                if (segmentLabel && (c.label || '') !== segmentLabel) return false;
                if (segmentChannel && (c.channel || 'WhatsApp') !== segmentChannel) return false;
                if (q) {
                    const hit = (c.name || '').toLowerCase().includes(q) || (c.phone || '').toLowerCase().includes(q);
                    if (!hit) return false;
                }
                return Boolean(c.phone);
            });
            setSelectedRecipients(matched.map((c) => ({
                id: c.id,
                name: c.name,
                phone: c.phone,
                email: c.email,
                consentStatus: c.consentStatus,
            })));
        } else if (audienceSource === 'CRM_GROUP') {
            let matched = [];
            if (selectedGroup === 'All Contacts') {
                matched = audiences;
            } else {
                matched = audiences.filter(a => a.group === selectedGroup);
            }
            setSelectedRecipients(matched.map(a => ({
                id: a.id,
                name: a.name,
                phone: a.phone,
                dob: a.dob,
                email: a.email,
                city: a.city
            })));
        } else if (audienceSource === 'CSV_IMPORT') {
            setSelectedRecipients(importedRecipients);
        } else if (audienceSource === 'MANUAL') {
            // Parse manual textarea lines
            const lines = manualInput.split('\n').filter(l => l.trim().length > 0);
            const parsed = lines.map((line, idx) => {
                const parts = line.split(',');
                const name = parts[0]?.trim() || `Recipient ${idx + 1}`;
                const phone = parts[1]?.trim() || parts[0]?.trim();
                return {
                    id: `manual-${idx}`,
                    name,
                    phone
                };
            }).filter(r => r.phone && r.phone.replace(/\D/g, '').length >= 7);
            setSelectedRecipients(parsed);
        }
    }, [audienceSource, selectedGroup, importedRecipients, manualInput, audiences, contacts, segmentLabel, segmentChannel, segmentSearch]);

    // Refresh server-side cost estimate on Step 3
    useEffect(() => {
        if (!isWizardOpen || currentStep !== 3) return;
        let cancelled = false;
        const segmentPayload =
            audienceSource === 'CONTACTS_FILTER'
                ? {
                    source: 'CONTACTS_FILTER',
                    ...(segmentLabel ? { label: segmentLabel } : {}),
                    ...(segmentChannel ? { channel: segmentChannel } : {}),
                    ...(segmentSearch.trim() ? { search: segmentSearch.trim() } : {}),
                }
                : audienceSource === 'CRM_GROUP'
                    ? { source: 'AUDIENCE_GROUP', groupName: selectedGroup }
                    : undefined;

        estimateCampaignCost({
            templateId: selectedTemplateId || null,
            channel: 'WhatsApp',
            ...(segmentPayload ? { segment: segmentPayload } : {}),
            recipientsCount: selectedRecipients.length,
        })
            .then((est) => {
                if (!cancelled && est) setCostEstimate(est);
            })
            .catch(() => {});
        return () => {
            cancelled = true;
        };
    }, [isWizardOpen, currentStep, selectedTemplateId, audienceSource, selectedGroup, segmentLabel, segmentChannel, segmentSearch, selectedRecipients.length, estimateCampaignCost]);

    const activeTemplate = templates.find(t => t.id === selectedTemplateId);

    // Extract dynamic variables {{1}}, {{2}} from active template body
    const templateVariableKeys = activeTemplate
        ? Array.from(new Set(
            ((activeTemplate.body || '').match(/\{\{(\d+)\}\}/g) || []).map(m => m.replace(/\D/g, ''))
          )).sort((a, b) => Number(a) - Number(b))
        : [];

    // Ensure mapping entries exist for each variable in the selected template
    useEffect(() => {
        if (templateVariableKeys.length > 0) {
            setVariableMappings(prev => {
                const next = { ...prev };
                templateVariableKeys.forEach(k => {
                    if (!next[k]) {
                        next[k] = {
                            source: k === '1' ? 'name' : 'custom',
                            customValue: '',
                            fallback: k === '1' ? 'Customer' : ''
                        };
                    }
                });
                return next;
            });
        }
    }, [selectedTemplateId]);

    if (!isWizardOpen) return null;

    const telegramSubKey =
        scopedCustomerId && scopedCustomerId !== 'All' && scopedCustomerId !== 'platform'
            ? scopedCustomerId
            : '__default__';
    const telegramSubscribers = telegramSubscribersByCustomer?.[telegramSubKey] || [];
    const selectedTelegramSubscribers = telegramSubscribers.filter((s) =>
        selectedTelegramChatIds.includes(String(s.chatId))
    );
    const telegramAudienceCount =
        telegramAudienceMode === 'ALL_OPTED_IN'
            ? telegramSubscribers.length
            : selectedTelegramSubscribers.length;

    // Step Validation (3-Step Flow)
    const validateStep = (step) => {
        const newErrors = {};

        if (step === 1) {
            if (!name.trim()) {
                newErrors.name = 'Campaign name is required.';
            }
            if (channel === 'Telegram') {
                if (telegramAudienceMode === 'SELECTED' && selectedTelegramSubscribers.length === 0) {
                    newErrors.audience = 'Please select at least 1 opted-in Telegram subscriber.';
                } else if (telegramAudienceMode === 'ALL_OPTED_IN' && telegramSubscribers.length === 0) {
                    newErrors.audience = 'No opted-in Telegram subscribers are available yet.';
                }
            } else if (selectedRecipients.length === 0) {
                newErrors.audience = 'Please select or import at least 1 valid recipient.';
            }
        } else if (step === 2) {
            if (channel === 'Telegram') {
                if (!telegramMessage.trim()) {
                    newErrors.template = 'Telegram broadcast message text is required.';
                } else if (telegramMessage.trim().length > 4096) {
                    newErrors.template = 'Telegram message cannot exceed 4096 characters.';
                }
            } else if (!selectedTemplateId) {
                newErrors.template = 'Please select an approved WhatsApp template.';
            } else {
                templateVariableKeys.forEach(key => {
                    const m = variableMappings[key];
                    if (m?.source === 'custom' && !m.customValue?.trim()) {
                        newErrors[`var_${key}`] = `Please enter a value for {{${key}}}.`;
                    }
                });
            }
        } else if (step === 3) {
            if (scheduleType === 'SCHEDULED') {
                if (!scheduledDate) {
                    newErrors.scheduledDate = 'Please choose a schedule date.';
                }
                if (!scheduledTime) {
                    newErrors.scheduledTime = 'Please choose a schedule time.';
                }
            }
        }

        setErrors(newErrors);
        return Object.keys(newErrors).length === 0;
    };

    const handleNext = () => {
        if (validateStep(currentStep)) {
            setCurrentStep(prev => Math.min(prev + 1, 3));
        }
    };

    const handleBack = () => {
        setErrors({});
        setCurrentStep(prev => Math.max(prev - 1, 1));
    };

    // Build sample mapped variables for live preview
    const sampleRecipient = selectedRecipients[0] || { name: 'Aarav Patel', phone: '+91 98765 43210', city: 'London' };
    const renderedCustomVariables = templateVariableKeys.map(k => {
        const m = variableMappings[k] || {};
        let val = '';
        if (m.source === 'name') val = sampleRecipient.name || m.fallback || 'Applicant';
        else if (m.source === 'phone') val = sampleRecipient.phone || m.fallback || '';
        else if (m.source === 'email') val = sampleRecipient.email || m.fallback || '';
        else if (m.source === 'city') val = sampleRecipient.city || m.fallback || '';
        else if (m.source === 'dob') val = sampleRecipient.dob || m.fallback || '';
        else val = m.customValue || m.fallback || `[Value {{${k}}}]`;

        return { key: k, sample: val };
    });

    const handleSaveCampaign = (isDraft = false) => {
        if (!isDraft && !validateStep(currentStep)) return;

        // Build array of variable mapping objects
        const mappingsArray = templateVariableKeys.map(k => ({
            key: k,
            source: variableMappings[k]?.source || 'custom',
            customValue: variableMappings[k]?.customValue || '',
            fallback: variableMappings[k]?.fallback || ''
        }));

        let finalStatus = 'Draft';
        let scheduledForValue = null;

        if (!isDraft) {
            if (scheduleType === 'SCHEDULED') {
                finalStatus = 'Scheduled';
                scheduledForValue = toScheduledIsoWithTimezone(scheduledDate, scheduledTime, timezone);
            } else {
                finalStatus = 'Running';
            }
        }

        const segmentPayload =
            audienceSource === 'CONTACTS_FILTER'
                ? {
                    source: 'CONTACTS_FILTER',
                    ...(segmentLabel ? { label: segmentLabel } : {}),
                    ...(segmentChannel ? { channel: segmentChannel } : {}),
                    ...(segmentSearch.trim() ? { search: segmentSearch.trim() } : {}),
                }
                : audienceSource === 'CRM_GROUP'
                    ? { source: 'AUDIENCE_GROUP', groupName: selectedGroup }
                    : undefined;

        const isTelegram = channel === 'Telegram';
        const campaignPayload = isTelegram
            ? {
                channel: 'Telegram',
                name: name.trim() || 'Untitled Telegram Broadcast',
                description: telegramMessage.trim(),
                type,
                status: finalStatus,
                templateId: null,
                templateName: 'Telegram Text Broadcast',
                templateCategory: 'Telegram',
                audienceSource: telegramAudienceMode,
                telegramAudienceMode,
                audienceGroupName: telegramAudienceMode === 'ALL_OPTED_IN' ? 'All Opted-In Subscribers' : 'Selected Subscribers',
                recipients: telegramAudienceMode === 'SELECTED'
                    ? selectedTelegramSubscribers.map((s) => ({
                        name: s.name || `Telegram User (${s.chatId})`,
                        phone: String(s.chatId),
                        consentStatus: 'Opted In',
                    }))
                    : [],
                totalRecipients: telegramAudienceCount,
                scheduledFor: scheduledForValue,
                timezone,
            }
            : {
                channel: 'WhatsApp',
                name: name.trim() || 'Untitled Campaign',
                description: description.trim(),
                type,
                status: finalStatus,
                templateId: selectedTemplateId,
                templateName: activeTemplate?.name || 'WhatsApp Template',
                templateCategory: activeTemplate?.category || 'Marketing',
                templateSnapshot: activeTemplate ? {
                    header: activeTemplate.header,
                    body: activeTemplate.body,
                    footer: activeTemplate.footer,
                    buttons: activeTemplate.buttons
                } : null,
                variableMappings: mappingsArray,
                audienceSource,
                audienceGroupName: audienceSource === 'CONTACTS_FILTER'
                    ? (segmentLabel || segmentChannel || 'CRM Contacts Segment')
                    : audienceSource === 'CRM_GROUP'
                        ? selectedGroup
                        : audienceSource === 'CSV_IMPORT'
                            ? 'Imported CSV List'
                            : 'Manual Numbers',
                ...(segmentPayload ? { segment: segmentPayload } : {}),
                recipients: selectedRecipients,
                scheduledFor: scheduledForValue,
                timezone
            };

        if (editingCampaign) {
            updateCampaign(editingCampaign.id, campaignPayload);
        } else {
            createCampaign(campaignPayload);
        }

        closeWizard();
    };

    return createPortal(
        <div
            className="glassmorphism-admin-root fixed inset-0 z-[9999] flex items-center justify-center p-3 sm:p-6 bg-[#0F2A4A]/35 sm:bg-[#0F2A4A]/18 backdrop-blur-md overflow-hidden"
            onClick={closeWizard}
        >
            <div
                role="dialog"
                aria-modal="true"
                onClick={(e) => e.stopPropagation()}
                className="glass-modal-dialog bg-[#16181D] border border-white/80 rounded-2xl w-full max-w-4xl shadow-2xl flex flex-col max-h-[88dvh] sm:max-h-[90dvh] overflow-hidden text-[#182B36]"
            >
                {/* Header & Step Indicator */}
                <div className="px-4 py-3.5 sm:px-6 sm:py-4 border-b border-[#2D333B] bg-[#111318] flex items-start sm:items-center justify-between gap-3 shrink-0">
                    <div className="min-w-0 flex-1">
                        <h2 className="text-[15px] sm:text-base font-bold text-white flex items-center gap-2 leading-snug">
                            <Sparkles className="w-5 h-5 text-[#8B5CF6] shrink-0" />
                            <span className="truncate">{editingCampaign ? 'Edit WhatsApp Campaign' : 'Create New WhatsApp Campaign'}</span>
                        </h2>
                        <p className="text-xs text-slate-400 mt-0.5 leading-snug">
                            3 simple steps: Name &amp; Audience &bull; Select Template &bull; Schedule &amp; Launch
                        </p>
                    </div>
                    <button
                        type="button"
                        onClick={closeWizard}
                        aria-label="Close campaign wizard"
                        className="min-w-[40px] min-h-[40px] sm:min-w-0 sm:min-h-0 sm:w-8 sm:h-8 rounded-xl sm:rounded-lg bg-[#1C1F26] border border-[#2D333B] flex items-center justify-center text-slate-400 hover:text-white hover:border-slate-500 transition-colors shrink-0"
                    >
                        <X className="w-4 h-4" />
                    </button>
                </div>

                {/* Step Navigation Pill Stepper */}
                <div className="px-4 py-2.5 sm:px-6 sm:py-3 bg-[#16181D] border-b border-[#2D333B] overflow-x-auto overscroll-x-contain shrink-0">
                    <div className="flex items-center justify-between gap-2 min-w-max sm:min-w-[460px]">
                        {[
                            { num: 1, label: 'Name & Audience' },
                            { num: 2, label: channel === 'Telegram' ? 'Compose Message' : 'Select Template' },
                            { num: 3, label: 'Schedule & Launch' }
                        ].map((step, idx) => {
                            const isDone = currentStep > step.num;
                            const isActive = currentStep === step.num;
                            return (
                                <React.Fragment key={step.num}>
                                    <button
                                        type="button"
                                        onClick={() => {
                                            if (step.num < currentStep) setCurrentStep(step.num);
                                        }}
                                        disabled={step.num > currentStep}
                                        className={`flex items-center gap-1.5 sm:gap-2 py-1 text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                                            isActive
                                                ? 'text-[#8B5CF6] font-bold'
                                                : isDone
                                                    ? 'text-emerald-400 cursor-pointer'
                                                    : 'text-slate-500 cursor-not-allowed'
                                        }`}
                                    >
                                        <div className={`w-6 h-6 rounded-full flex items-center justify-center text-[11px] font-bold border shrink-0 ${
                                            isActive
                                                ? 'bg-[#8B5CF6] text-white border-[#8B5CF6]'
                                                : isDone
                                                    ? 'bg-emerald-500/20 text-emerald-400 border-emerald-500/40'
                                                    : 'bg-[#1C1F26] text-slate-500 border-[#2D333B]'
                                        }`}>
                                            {isDone ? <Check className="w-3.5 h-3.5 stroke-[3]" /> : step.num}
                                        </div>
                                        <span>{step.label}</span>
                                    </button>
                                    {idx < 2 && (
                                        <div className={`h-[2px] w-8 sm:w-auto sm:flex-1 sm:mx-4 shrink-0 ${
                                            currentStep > idx + 1 ? 'bg-emerald-500/40' : 'bg-[#2D333B]'
                                        }`} />
                                    )}
                                </React.Fragment>
                            );
                        })}
                    </div>
                </div>

                {/* Body Content by Step */}
                <div className="p-4 sm:p-6 overflow-y-auto overscroll-contain space-y-5 sm:space-y-6 flex-1 min-h-0">
                    {/* STEP 1: Campaign Name & Target Audience */}
                    {currentStep === 1 && (
                        <div className="space-y-5">
                            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
                                <div className="flex-1">
                                    <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                                        Campaign Name <span className="text-rose-400">*</span>
                                    </label>
                                    <input
                                        type="text"
                                        value={name}
                                        onChange={(e) => {
                                            setName(e.target.value);
                                            if (errors.name) setErrors(prev => ({ ...prev, name: null }));
                                        }}
                                        placeholder="e.g. Festive Offer, Appointment Follow-up, Weekend Broadcast"
                                        className={`w-full min-h-[42px] bg-[#1C1F26] border rounded-xl px-3.5 py-2 text-xs text-white placeholder-slate-500 outline-none transition-all ${
                                            errors.name ? 'border-rose-500 ring-1 ring-rose-500/30' : 'border-[#2D333B] focus:border-[#8B5CF6]'
                                        }`}
                                    />
                                    {errors.name && (
                                        <p className="text-rose-400 text-[11px] mt-1 flex items-center gap-1">
                                            <AlertCircle className="w-3.5 h-3.5 shrink-0" /> {errors.name}
                                        </p>
                                    )}
                                </div>
                                <div className="flex items-center gap-2 bg-[#1C1F26] px-3.5 py-2.5 rounded-xl border border-[#2D333B] text-xs shrink-0">
                                    <Users className="w-4 h-4 text-[#8B5CF6]" />
                                    <span>Recipients: <strong className="text-white">{channel === 'Telegram' ? telegramAudienceCount : selectedRecipients.length}</strong></span>
                                </div>
                            </div>

                            {/* Channel Selector */}
                            {!editingCampaign && (
                                <div className="grid grid-cols-2 gap-3">
                                    <button
                                        type="button"
                                        onClick={() => {
                                            setChannel('WhatsApp');
                                            setErrors({});
                                        }}
                                        className={`p-3 rounded-xl border text-left transition-all ${
                                            channel === 'WhatsApp'
                                                ? 'bg-[#25D366]/15 border-[#25D366] text-white'
                                                : 'bg-[#1C1F26] border-[#2D333B] text-slate-400 hover:text-white'
                                        }`}
                                    >
                                        <p className="text-xs font-bold">WhatsApp Broadcast</p>
                                        <p className="text-[11px] text-slate-400 mt-0.5">Meta-approved templates &amp; segments</p>
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => {
                                            setChannel('Telegram');
                                            setErrors({});
                                        }}
                                        className={`p-3 rounded-xl border text-left transition-all ${
                                            channel === 'Telegram'
                                                ? 'bg-sky-500/15 border-sky-500 text-white'
                                                : 'bg-[#1C1F26] border-[#2D333B] text-slate-400 hover:text-white'
                                        }`}
                                    >
                                        <p className="text-xs font-bold">Telegram Broadcast</p>
                                        <p className="text-[11px] text-slate-400 mt-0.5">Plain-text broadcast to opted-in subscribers</p>
                                    </button>
                                </div>
                            )}

                            {channel === 'Telegram' ? (
                                <div className="space-y-4">
                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                        <button
                                            type="button"
                                            onClick={() => {
                                                setTelegramAudienceMode('ALL_OPTED_IN');
                                                if (errors.audience) setErrors((prev) => ({ ...prev, audience: null }));
                                            }}
                                            className={`p-3.5 rounded-xl border text-left transition-all ${
                                                telegramAudienceMode === 'ALL_OPTED_IN'
                                                    ? 'bg-sky-500/15 border-sky-500 text-white'
                                                    : 'bg-[#1C1F26] border-[#2D333B] text-slate-400 hover:text-white'
                                            }`}
                                        >
                                            <p className="text-xs font-bold">All Opted-In Subscribers</p>
                                            <p className="text-[11px] text-slate-400 mt-0.5">
                                                Send to all {telegramSubscribers.length} active opted-in Telegram subscribers
                                            </p>
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => {
                                                setTelegramAudienceMode('SELECTED');
                                                if (errors.audience) setErrors((prev) => ({ ...prev, audience: null }));
                                            }}
                                            className={`p-3.5 rounded-xl border text-left transition-all ${
                                                telegramAudienceMode === 'SELECTED'
                                                    ? 'bg-sky-500/15 border-sky-500 text-white'
                                                    : 'bg-[#1C1F26] border-[#2D333B] text-slate-400 hover:text-white'
                                            }`}
                                        >
                                            <p className="text-xs font-bold">Selected Subscribers</p>
                                            <p className="text-[11px] text-slate-400 mt-0.5">
                                                Pick specific opted-in subscribers ({selectedTelegramSubscribers.length} selected)
                                            </p>
                                        </button>
                                    </div>

                                    {telegramAudienceMode === 'SELECTED' && (
                                        <div className="bg-[#111318] p-4 rounded-2xl border border-[#2D333B] space-y-3">
                                            <div className="flex items-center justify-between gap-2">
                                                <span className="text-xs font-semibold text-slate-300">
                                                    Opted-In Telegram Subscribers ({telegramSubscribers.length})
                                                </span>
                                                {telegramSubscribers.length > 0 && (
                                                    <div className="flex items-center gap-2 text-[11px]">
                                                        <button
                                                            type="button"
                                                            onClick={() => setSelectedTelegramChatIds(telegramSubscribers.map((s) => String(s.chatId)))}
                                                            className="text-sky-400 hover:underline font-semibold"
                                                        >
                                                            Select All
                                                        </button>
                                                        <button
                                                            type="button"
                                                            onClick={() => setSelectedTelegramChatIds([])}
                                                            className="text-slate-400 hover:underline"
                                                        >
                                                            Clear
                                                        </button>
                                                    </div>
                                                )}
                                            </div>
                                            {loadingTelegramSubscribers ? (
                                                <p className="text-xs text-slate-400 py-4 text-center">Loading Telegram subscribers...</p>
                                            ) : telegramSubscribers.length === 0 ? (
                                                <p className="text-xs text-slate-500 py-4 text-center">
                                                    No opted-in Telegram subscribers found. Connect your bot and have users send /start.
                                                </p>
                                            ) : (
                                                <div className="max-h-56 overflow-y-auto space-y-1.5 pr-1">
                                                    {telegramSubscribers.map((sub) => {
                                                        const cid = String(sub.chatId);
                                                        const checked = selectedTelegramChatIds.includes(cid);
                                                        return (
                                                            <label
                                                                key={cid}
                                                                className={`flex items-center justify-between gap-3 p-2.5 rounded-xl border cursor-pointer transition-colors ${
                                                                    checked
                                                                        ? 'bg-sky-500/10 border-sky-500/40'
                                                                        : 'bg-[#1C1F26] border-[#2D333B] hover:border-slate-600'
                                                                }`}
                                                            >
                                                                <div className="flex items-center gap-2.5 min-w-0">
                                                                    <input
                                                                        type="checkbox"
                                                                        checked={checked}
                                                                        onChange={(e) => {
                                                                            setSelectedTelegramChatIds((prev) =>
                                                                                e.target.checked
                                                                                    ? [...prev, cid]
                                                                                    : prev.filter((id) => id !== cid)
                                                                            );
                                                                            if (errors.audience) setErrors((prev) => ({ ...prev, audience: null }));
                                                                        }}
                                                                        className="accent-sky-500"
                                                                    />
                                                                    <div className="min-w-0">
                                                                        <p className="text-xs font-semibold text-white truncate">{sub.name}</p>
                                                                        <p className="text-[11px] font-mono text-slate-400">Chat ID: {cid}</p>
                                                                    </div>
                                                                </div>
                                                                <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-400 border border-emerald-500/20 shrink-0">
                                                                    Opted In
                                                                </span>
                                                            </label>
                                                        );
                                                    })}
                                                </div>
                                            )}
                                        </div>
                                    )}
                                </div>
                            ) : (
                            <>
                            {/* Audience Source Tabs */}
                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                                <button
                                    type="button"
                                    onClick={() => setAudienceSource('CONTACTS_FILTER')}
                                    className={`p-3 rounded-xl border text-left transition-all ${
                                        audienceSource === 'CONTACTS_FILTER'
                                            ? 'bg-[#8B5CF6]/15 border-[#8B5CF6] text-white'
                                            : 'bg-[#1C1F26] border-[#2D333B] text-slate-400 hover:text-white'
                                    }`}
                                >
                                    <p className="text-xs font-bold">Segment Contacts</p>
                                    <p className="text-[11px] text-slate-400 mt-0.5">Filter by label, channel &amp; search</p>
                                </button>

                                <button
                                    type="button"
                                    onClick={() => setAudienceSource('CRM_GROUP')}
                                    className={`p-3 rounded-xl border text-left transition-all ${
                                        audienceSource === 'CRM_GROUP'
                                            ? 'bg-[#8B5CF6]/15 border-[#8B5CF6] text-white'
                                            : 'bg-[#1C1F26] border-[#2D333B] text-slate-400 hover:text-white'
                                    }`}
                                >
                                    <p className="text-xs font-bold">1. CRM Contacts</p>
                                    <p className="text-[11px] text-slate-400 mt-0.5">Select saved contact segments</p>
                                </button>

                                <button
                                    type="button"
                                    onClick={() => setAudienceSource('CSV_IMPORT')}
                                    className={`p-3 rounded-xl border text-left transition-all ${
                                        audienceSource === 'CSV_IMPORT'
                                            ? 'bg-[#8B5CF6]/15 border-[#8B5CF6] text-white'
                                            : 'bg-[#1C1F26] border-[#2D333B] text-slate-400 hover:text-white'
                                    }`}
                                >
                                    <p className="text-xs font-bold">2. Excel / CSV Import</p>
                                    <p className="text-[11px] text-slate-400 mt-0.5">Upload .csv or .xlsx contact list</p>
                                </button>

                                <button
                                    type="button"
                                    onClick={() => setAudienceSource('MANUAL')}
                                    className={`p-3 rounded-xl border text-left transition-all ${
                                        audienceSource === 'MANUAL'
                                            ? 'bg-[#8B5CF6]/15 border-[#8B5CF6] text-white'
                                            : 'bg-[#1C1F26] border-[#2D333B] text-slate-400 hover:text-white'
                                    }`}
                                >
                                    <p className="text-xs font-bold">3. Manual Numbers</p>
                                    <p className="text-[11px] text-slate-400 mt-0.5">Paste names and WhatsApp numbers</p>
                                </button>
                            </div>

                            {/* Source Content Area */}
                            {audienceSource === 'CONTACTS_FILTER' && (
                                <div className="bg-[#111318] p-4 rounded-2xl border border-[#2D333B] space-y-3">
                                    <label className="block text-xs font-semibold text-slate-300">
                                        Filter CRM Contacts (Opted-Out Automatically Excluded)
                                    </label>
                                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                                        <input
                                            type="text"
                                            value={segmentSearch}
                                            onChange={(e) => setSegmentSearch(e.target.value)}
                                            placeholder="Search name or phone..."
                                            className="bg-[#1C1F26] border border-[#2D333B] rounded-xl px-3 py-2 text-xs text-white placeholder-slate-500 outline-none focus:border-[#8B5CF6]"
                                        />
                                        <select
                                            value={segmentLabel}
                                            onChange={(e) => setSegmentLabel(e.target.value)}
                                            className="bg-[#1C1F26] border border-[#2D333B] rounded-xl px-3 py-2 text-xs text-white outline-none focus:border-[#8B5CF6]"
                                        >
                                            <option value="">All Labels</option>
                                            {Array.from(new Set((contacts || []).map((c) => c.label).filter(Boolean))).map((lbl) => (
                                                <option key={lbl} value={lbl}>{lbl}</option>
                                            ))}
                                        </select>
                                        <select
                                            value={segmentChannel}
                                            onChange={(e) => setSegmentChannel(e.target.value)}
                                            className="bg-[#1C1F26] border border-[#2D333B] rounded-xl px-3 py-2 text-xs text-white outline-none focus:border-[#8B5CF6]"
                                        >
                                            <option value="">All Channels</option>
                                            <option value="WhatsApp">WhatsApp</option>
                                            <option value="Facebook">Facebook</option>
                                            <option value="Website">Website</option>
                                        </select>
                                    </div>
                                </div>
                            )}

                            {audienceSource === 'CRM_GROUP' && (
                                <div className="bg-[#111318] p-4 rounded-2xl border border-[#2D333B] space-y-3">
                                    <label className="block text-xs font-semibold text-slate-300">
                                        Choose Group / Category
                                    </label>
                                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                                        {groups.map((group) => {
                                            const count = group === 'All Contacts' 
                                                ? audiences.length 
                                                : audiences.filter(a => a.group === group).length;
                                            const isSelected = selectedGroup === group;
                                            return (
                                                <div
                                                    key={group}
                                                    onClick={() => setSelectedGroup(group)}
                                                    className={`p-3 rounded-xl border cursor-pointer transition-all ${
                                                        isSelected
                                                            ? 'bg-[#8B5CF6]/20 border-[#8B5CF6] text-white shadow-sm'
                                                            : 'bg-[#1C1F26] border-[#2D333B] text-slate-300 hover:border-slate-500'
                                                    }`}
                                                >
                                                    <div className="flex items-center justify-between">
                                                        <span className="text-xs font-bold">{group}</span>
                                                        <span className="text-[11px] px-2 py-0.5 rounded-full bg-[#111318] text-slate-400 border border-[#2D333B]">
                                                            {count}
                                                        </span>
                                                    </div>
                                                </div>
                                            );
                                        })}
                                    </div>
                                </div>
                            )}

                            {audienceSource === 'CSV_IMPORT' && (
                                <CsvCustomerImporter
                                    onImportSuccess={(validList) => {
                                        setImportedRecipients(validList);
                                        if (errors.audience) setErrors(prev => ({ ...prev, audience: null }));
                                    }}
                                />
                            )}

                            {audienceSource === 'MANUAL' && (
                                <div className="bg-[#111318] p-4 rounded-2xl border border-[#2D333B] space-y-3">
                                    <div>
                                        <label className="block text-xs font-semibold text-slate-300 mb-1">
                                            Enter Contacts (One per line: Name, Phone)
                                        </label>
                                        <p className="text-[11px] text-slate-500">
                                            Example: Aarav Patel, +91 98765 43210
                                        </p>
                                    </div>
                                    <textarea
                                        value={manualInput}
                                        onChange={(e) => setManualInput(e.target.value)}
                                        rows={5}
                                        placeholder="Aarav Patel, +91 98765 43210&#10;Rohan Verma, +91 98111 22334"
                                        className="w-full bg-[#1C1F26] border border-[#2D333B] focus:border-[#8B5CF6] rounded-xl p-3 text-xs text-white placeholder-slate-600 outline-none font-mono"
                                    />
                                </div>
                            )}

                            {selectedRecipients.length > 0 && (
                                <div className="p-3.5 bg-[#111318] rounded-xl border border-[#2D333B] space-y-2">
                                    <div className="flex items-center justify-between text-xs">
                                        <span className="font-semibold text-slate-300">Selected Audience ({selectedRecipients.length} total)</span>
                                        <span className="text-slate-500 text-[11px]">First 6 shown</span>
                                    </div>
                                    <div className="flex flex-wrap gap-2">
                                        {selectedRecipients.slice(0, 6).map((r, i) => (
                                            <div key={i} className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-[#1C1F26] border border-[#2D333B] text-xs text-slate-300">
                                                <span className="font-medium text-white">{r.name}</span>
                                                <span className="text-[11px] text-slate-500 font-mono">({r.phone})</span>
                                            </div>
                                        ))}
                                        {selectedRecipients.length > 6 && (
                                            <span className="px-2.5 py-1 rounded-lg bg-[#1C1F26] border border-[#2D333B] text-xs text-slate-400">
                                                +{selectedRecipients.length - 6} more
                                            </span>
                                        )}
                                    </div>
                                </div>
                            )}
                            </>
                            )}

                            {errors.audience && (
                                <p className="text-rose-400 text-xs flex items-center gap-1.5 mt-2">
                                    <AlertCircle className="w-4 h-4" /> {errors.audience}
                                </p>
                            )}
                        </div>
                    )}

                    {/* STEP 2: Template Selection & Variable Mapping (WhatsApp) OR Plain-Text Message (Telegram) */}
                    {currentStep === 2 && (
                        <div className="space-y-6">
                            {channel === 'Telegram' ? (
                                <div className="space-y-4">
                                    <div>
                                        <h3 className="text-sm font-bold text-white mb-0.5">Step 2: Compose Telegram Broadcast Message</h3>
                                        <p className="text-xs text-slate-400">
                                            Write a plain-text message (up to 4096 characters). No WhatsApp templates are required.
                                        </p>
                                    </div>
                                    <div className="bg-[#111318] border border-[#2D333B] rounded-2xl p-4 space-y-2">
                                        <div className="flex items-center justify-between text-xs">
                                            <label className="font-semibold text-slate-300">
                                                Message Text <span className="text-rose-400">*</span>
                                            </label>
                                            <span className={`font-mono text-[11px] ${telegramMessage.length > 4096 ? 'text-rose-400' : 'text-slate-400'}`}>
                                                {telegramMessage.length} / 4096
                                            </span>
                                        </div>
                                        <textarea
                                            rows={6}
                                            maxLength={4096}
                                            value={telegramMessage}
                                            onChange={(e) => {
                                                setTelegramMessage(e.target.value);
                                                if (errors.template) setErrors((prev) => ({ ...prev, template: null }));
                                            }}
                                            placeholder="Enter your Telegram broadcast message..."
                                            className="w-full bg-[#1C1F26] border border-[#2D333B] focus:border-sky-500 rounded-xl p-3 text-xs text-white placeholder-slate-500 outline-none resize-y"
                                        />
                                        {errors.template && (
                                            <p className="text-rose-400 text-xs flex items-center gap-1.5">
                                                <AlertCircle className="w-4 h-4" /> {errors.template}
                                            </p>
                                        )}
                                    </div>
                                </div>
                            ) : (
                            <>
                            <div>
                                <h3 className="text-sm font-bold text-white mb-0.5">Step 2: Select Approved Meta Template &amp; Variables</h3>
                                <p className="text-xs text-slate-400">
                                    Pick a Meta-approved template and map dynamic placeholders to contact fields.
                                </p>
                            </div>

                            {/* Template Selector Component */}
                            <WhatsAppTemplateSelector
                                selectedTemplateId={selectedTemplateId}
                                onSelectTemplate={(tpl) => {
                                    setSelectedTemplateId(tpl.id);
                                    if (errors.template) setErrors(prev => ({ ...prev, template: null }));
                                }}
                                approvedOnly={true}
                            />

                            {errors.template && (
                                <p className="text-rose-400 text-xs flex items-center gap-1.5">
                                    <AlertCircle className="w-4 h-4" /> {errors.template}
                                </p>
                            )}

                            {/* Variable Mapping Section (Visible once template selected) */}
                            {activeTemplate && (
                                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 pt-4 border-t border-[#2D333B]">
                                    {/* Mappings Column */}
                                    <div className="space-y-4">
                                        <div className="flex items-center justify-between">
                                            <h4 className="text-xs font-bold text-slate-300 uppercase tracking-wider flex items-center gap-1.5">
                                                <Sparkles className="w-3.5 h-3.5 text-[#8B5CF6]" />
                                                Dynamic Variables Configuration
                                            </h4>
                                            <span className="text-[11px] text-slate-500">
                                                {templateVariableKeys.length} variable(s) detected
                                            </span>
                                        </div>

                                        {templateVariableKeys.length === 0 ? (
                                            <p className="text-xs text-slate-500 italic p-3 bg-[#111318] rounded-xl border border-[#2D333B]">
                                                This template has no dynamic variable placeholders. The message body will be sent as standard text.
                                            </p>
                                        ) : (
                                            <div className="space-y-3">
                                                {templateVariableKeys.map(k => {
                                                    const currentMap = variableMappings[k] || { source: 'custom', customValue: '', fallback: '' };
                                                    const hasErr = errors[`var_${k}`];
                                                    return (
                                                        <div key={k} className="p-3.5 bg-[#111318] rounded-xl border border-[#2D333B] space-y-2">
                                                            <div className="flex items-center justify-between">
                                                                <span className="text-xs font-bold text-[#8B5CF6] font-mono">
                                                                    Placeholder: {`{{${k}}}`}
                                                                </span>
                                                                <div className="flex items-center gap-2 text-xs">
                                                                    <button
                                                                        type="button"
                                                                        onClick={() => {
                                                                            setVariableMappings(prev => ({
                                                                                ...prev,
                                                                                [k]: { ...prev[k], source: 'name' }
                                                                            }));
                                                                        }}
                                                                        className={`px-2 py-0.5 rounded text-[11px] font-medium transition-colors ${
                                                                            currentMap.source !== 'custom' 
                                                                                ? 'bg-[#8B5CF6] text-white' 
                                                                                : 'bg-[#1C1F26] text-slate-400 hover:text-white'
                                                                        }`}
                                                                    >
                                                                        Customer Field
                                                                    </button>
                                                                    <button
                                                                        type="button"
                                                                        onClick={() => {
                                                                            setVariableMappings(prev => ({
                                                                                ...prev,
                                                                                [k]: { ...prev[k], source: 'custom' }
                                                                            }));
                                                                        }}
                                                                        className={`px-2 py-0.5 rounded text-[11px] font-medium transition-colors ${
                                                                            currentMap.source === 'custom' 
                                                                                ? 'bg-[#8B5CF6] text-white' 
                                                                                : 'bg-[#1C1F26] text-slate-400 hover:text-white'
                                                                        }`}
                                                                    >
                                                                        Static / Custom Text
                                                                    </button>
                                                                </div>
                                                            </div>

                                                            {currentMap.source !== 'custom' ? (
                                                                <div className="grid grid-cols-2 gap-2">
                                                                    <div>
                                                                        <label className="block text-[10px] text-slate-400 mb-1">Customer Field</label>
                                                                        <select
                                                                            value={currentMap.source}
                                                                            onChange={(e) => {
                                                                                const newSource = e.target.value;
                                                                                setVariableMappings(prev => ({
                                                                                    ...prev,
                                                                                    [k]: { ...prev[k], source: newSource }
                                                                                }));
                                                                            }}
                                                                            className="w-full bg-[#1C1F26] border border-[#2D333B] rounded-lg px-2.5 py-1.5 text-xs text-white outline-none"
                                                                        >
                                                                            <option value="name">Customer Full Name</option>
                                                                            <option value="phone">Phone Number</option>
                                                                            <option value="city">City / Country</option>
                                                                            <option value="email">Email Address</option>
                                                                            <option value="dob">Date of Birth</option>
                                                                        </select>
                                                                    </div>
                                                                    <div>
                                                                        <label className="block text-[10px] text-slate-400 mb-1">Fallback Value</label>
                                                                        <input
                                                                            type="text"
                                                                            value={currentMap.fallback || ''}
                                                                            onChange={(e) => {
                                                                                const val = e.target.value;
                                                                                setVariableMappings(prev => ({
                                                                                    ...prev,
                                                                                    [k]: { ...prev[k], fallback: val }
                                                                                }));
                                                                            }}
                                                                            placeholder="e.g. Customer"
                                                                            className="w-full bg-[#1C1F26] border border-[#2D333B] rounded-lg px-2.5 py-1.5 text-xs text-white outline-none"
                                                                        />
                                                                    </div>
                                                                </div>
                                                            ) : (
                                                                <div>
                                                                    <label className="block text-[10px] text-slate-400 mb-1">Custom Text for All Recipients</label>
                                                                    <input
                                                                        type="text"
                                                                        value={currentMap.customValue || ''}
                                                                        onChange={(e) => {
                                                                            const val = e.target.value;
                                                                            setVariableMappings(prev => ({
                                                                                ...prev,
                                                                                [k]: { ...prev[k], customValue: val }
                                                                            }));
                                                                            if (hasErr) setErrors(prev => ({ ...prev, [`var_${k}`]: null }));
                                                                        }}
                                                                        placeholder="e.g. Tomorrow at 10:00 AM, VISA2026, or $500"
                                                                        className={`w-full bg-[#1C1F26] border rounded-lg px-2.5 py-1.5 text-xs text-white outline-none ${
                                                                            hasErr ? 'border-rose-500' : 'border-[#2D333B] focus:border-[#8B5CF6]'
                                                                        }`}
                                                                    />
                                                                    {hasErr && <p className="text-rose-400 text-[10px] mt-1">{hasErr}</p>}
                                                                </div>
                                                            )}
                                                        </div>
                                                    );
                                                })}
                                            </div>
                                        )}
                                    </div>

                                    {/* Live Personalized Preview Column */}
                                    <div className="space-y-3">
                                        <div className="flex items-center justify-between">
                                            <h4 className="text-xs font-bold text-slate-300 uppercase tracking-wider flex items-center gap-1.5">
                                                <Eye className="w-3.5 h-3.5 text-[#25D366]" />
                                                Personalized Preview for Sample Recipient
                                            </h4>
                                            <span className="text-[11px] text-slate-400 font-medium">
                                                Sample: {sampleRecipient.name}
                                            </span>
                                        </div>

                                        <WhatsAppTemplatePreview
                                            template={activeTemplate}
                                            customVariables={renderedCustomVariables}
                                        />
                                    </div>
                                </div>
                            )}
                            </>
                            )}
                        </div>
                    )}

                    {/* STEP 3: Schedule, Review & Launch */}
                    {currentStep === 3 && (
                        <div className="space-y-5">
                            <div>
                                <h3 className="text-sm font-bold text-white mb-0.5">Step 3: Schedule &amp; Launch</h3>
                                <p className="text-xs text-slate-400">
                                    Choose when to send, verify recipients &amp; cost, and launch your campaign.
                                </p>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                                <div
                                    onClick={() => setScheduleType('IMMEDIATE')}
                                    className={`p-3.5 rounded-xl border cursor-pointer transition-all ${
                                        scheduleType === 'IMMEDIATE'
                                            ? 'bg-[#8B5CF6]/15 border-[#8B5CF6] ring-1 ring-[#8B5CF6]/30'
                                            : 'bg-[#1C1F26] border-[#2D333B] hover:border-slate-600'
                                    }`}
                                >
                                    <div className="flex items-center justify-between mb-1">
                                        <span className="text-xs font-bold text-white flex items-center gap-2">
                                            <Send className="w-4 h-4 text-[#8B5CF6]" />
                                            Send Now
                                        </span>
                                        {scheduleType === 'IMMEDIATE' && <CheckCircle2 className="w-4 h-4 text-[#8B5CF6]" />}
                                    </div>
                                    <p className="text-[11px] text-slate-400">Start dispatching messages immediately.</p>
                                </div>

                                <div
                                    onClick={() => setScheduleType('SCHEDULED')}
                                    className={`p-3.5 rounded-xl border cursor-pointer transition-all ${
                                        scheduleType === 'SCHEDULED'
                                            ? 'bg-[#8B5CF6]/15 border-[#8B5CF6] ring-1 ring-[#8B5CF6]/30'
                                            : 'bg-[#1C1F26] border-[#2D333B] hover:border-slate-600'
                                    }`}
                                >
                                    <div className="flex items-center justify-between mb-1">
                                        <span className="text-xs font-bold text-white flex items-center gap-2">
                                            <Calendar className="w-4 h-4 text-[#8B5CF6]" />
                                            Schedule for Later
                                        </span>
                                        {scheduleType === 'SCHEDULED' && <CheckCircle2 className="w-4 h-4 text-[#8B5CF6]" />}
                                    </div>
                                    <p className="text-[11px] text-slate-400">Pick a future date, time, and timezone.</p>
                                </div>
                            </div>

                            {scheduleType === 'SCHEDULED' && (
                                <div className="p-4 bg-[#111318] rounded-2xl border border-[#2D333B] grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                                    <div>
                                        <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                                            Date <span className="text-rose-400">*</span>
                                        </label>
                                        <input
                                            type="date"
                                            value={scheduledDate}
                                            onChange={(e) => {
                                                setScheduledDate(e.target.value);
                                                if (errors.scheduledDate) setErrors(prev => ({ ...prev, scheduledDate: null }));
                                            }}
                                            className={`w-full bg-[#1C1F26] border rounded-xl px-3 py-2 text-xs text-white outline-none ${
                                                errors.scheduledDate ? 'border-rose-500' : 'border-[#2D333B] focus:border-[#8B5CF6]'
                                            }`}
                                        />
                                        {errors.scheduledDate && <p className="text-rose-400 text-[10px] mt-1">{errors.scheduledDate}</p>}
                                    </div>

                                    <div>
                                        <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                                            Time <span className="text-rose-400">*</span>
                                        </label>
                                        <input
                                            type="time"
                                            value={scheduledTime}
                                            onChange={(e) => {
                                                setScheduledTime(e.target.value);
                                                if (errors.scheduledTime) setErrors(prev => ({ ...prev, scheduledTime: null }));
                                            }}
                                            className={`w-full bg-[#1C1F26] border rounded-xl px-3 py-2 text-xs text-white outline-none ${
                                                errors.scheduledTime ? 'border-rose-500' : 'border-[#2D333B] focus:border-[#8B5CF6]'
                                            }`}
                                        />
                                        {errors.scheduledTime && <p className="text-rose-400 text-[10px] mt-1">{errors.scheduledTime}</p>}
                                    </div>

                                    <div>
                                        <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                                            Timezone
                                        </label>
                                        <select
                                            value={timezone}
                                            onChange={(e) => setTimezone(e.target.value)}
                                            className="w-full bg-[#1C1F26] border border-[#2D333B] focus:border-[#8B5CF6] rounded-xl px-3 py-2 text-xs text-white outline-none"
                                        >
                                            {TIMEZONE_OPTIONS.map(tz => (
                                                <option key={tz} value={tz}>{tz}</option>
                                            ))}
                                        </select>
                                    </div>
                                </div>
                            )}

                            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                                <div className="space-y-4">
                                    <div className="bg-[#111318] p-4 rounded-2xl border border-[#2D333B] space-y-3">
                                        <h4 className="text-xs font-bold text-slate-300 uppercase tracking-wider flex items-center gap-2">
                                            <FileText className="w-4 h-4 text-[#8B5CF6]" />
                                            Campaign Summary
                                        </h4>

                                        <div className="divide-y divide-[#2D333B]/50 text-xs">
                                            <div className="py-2 flex justify-between gap-2">
                                                <span className="text-slate-400">Campaign Name:</span>
                                                <span className="font-semibold text-white text-right">{name}</span>
                                            </div>
                                            <div className="py-2 flex justify-between gap-2">
                                                <span className="text-slate-400">Channel:</span>
                                                <span className="font-semibold text-white text-right">{channel}</span>
                                            </div>
                                            <div className="py-2 flex justify-between gap-2">
                                                <span className="text-slate-400">Recipients:</span>
                                                <span className="font-semibold text-white text-right">
                                                    {channel === 'Telegram'
                                                        ? `${telegramAudienceCount} (${telegramAudienceMode === 'ALL_OPTED_IN' ? 'All Opted-In Subscribers' : 'Selected Subscribers'})`
                                                        : `${selectedRecipients.length} (${audienceSource === 'CRM_GROUP' ? selectedGroup : audienceSource === 'CSV_IMPORT' ? 'CSV Import' : 'Manual Entry'})`}
                                                </span>
                                            </div>
                                            {channel === 'WhatsApp' && (
                                            <div className="py-2 flex justify-between gap-2">
                                                <span className="text-slate-400">Template:</span>
                                                <span className="font-semibold text-[#25D366] text-right">
                                                    {activeTemplate?.name} ({activeTemplate?.category})
                                                </span>
                                            </div>
                                            )}
                                            <div className="py-2 flex justify-between gap-2">
                                                <span className="text-slate-400">Timing:</span>
                                                <span className="font-semibold text-white text-right">
                                                    {scheduleType === 'IMMEDIATE' ? (
                                                        <span className="text-emerald-400">Send Immediately</span>
                                                    ) : (
                                                        <span>{scheduledDate} at {scheduledTime}</span>
                                                    )}
                                                </span>
                                            </div>
                                        </div>
                                    </div>

                                    {channel === 'WhatsApp' && (
                                    <>
                                    {/* Cost Estimation Banner */}
                                    <div className="bg-[#1C1F26] p-4 rounded-xl border border-sky-500/30 text-xs space-y-1.5">
                                        <div className="flex items-center justify-between">
                                            <span className="font-bold text-sky-300 flex items-center gap-1.5">
                                                <DollarSign className="w-4 h-4 text-sky-400" /> Estimated Broadcast Cost
                                            </span>
                                            <span className="font-mono text-sm font-black text-white">
                                                ${(costEstimate ? costEstimate.estimatedTotalCost : selectedRecipients.length * (Number(messagePricing?.[activeTemplate?.category || 'Marketing']?.unitPrice) || 0.045)).toFixed(2)} USD
                                            </span>
                                        </div>
                                        <p className="text-[11px] text-slate-400">
                                            {costEstimate ? costEstimate.optedInCount : selectedRecipients.length} recipients &times; ${(costEstimate ? costEstimate.unitPrice : (Number(messagePricing?.[activeTemplate?.category || 'Marketing']?.unitPrice) || 0.045)).toFixed(3)} per message ({costEstimate?.pricingCategory || activeTemplate?.category || 'Marketing'}).
                                            {costEstimate && !costEstimate.sufficientBalance && (
                                                <span className="block text-amber-400 font-semibold mt-1">
                                                    Warning: Wallet balance (${costEstimate.walletBalance.toFixed(2)}) is below estimated cost.
                                                </span>
                                            )}
                                        </p>
                                    </div>

                                    <div className="bg-[#16181D] p-3.5 rounded-xl border border-[#2D333B] space-y-2 text-xs">
                                        <div className="flex items-center gap-2">
                                            <Send className="w-4 h-4 text-indigo-400 shrink-0" />
                                            <span className="text-slate-300 font-semibold">Send Test Message Before Launch</span>
                                        </div>
                                        <div className="flex flex-col sm:flex-row gap-2">
                                            <input
                                                type="text"
                                                value={testPhone}
                                                onChange={(e) => setTestPhone(e.target.value)}
                                                placeholder="+919876543210"
                                                className="flex-1 bg-[#1C1F26] border border-[#2D333B] focus:border-indigo-500 rounded-lg px-3 py-1.5 text-xs text-white placeholder-slate-500 outline-none font-mono"
                                            />
                                            <button
                                                type="button"
                                                disabled={isSendingTest}
                                                onClick={async () => {
                                                    if (!testPhone.trim()) {
                                                        toast.error('Enter a test phone number (with country code).');
                                                        return;
                                                    }
                                                    setIsSendingTest(true);
                                                    try {
                                                        await sendTestCampaignMessage({
                                                            templateId: selectedTemplateId || null,
                                                            phone: testPhone.trim(),
                                                            name: 'Test Recipient',
                                                            message: activeTemplate?.body || description || name,
                                                        });
                                                        toast.success(`Test message sent to ${testPhone.trim()}`);
                                                    } catch (err) {
                                                        toast.error(err?.message || 'Test send failed');
                                                    } finally {
                                                        setIsSendingTest(false);
                                                    }
                                                }}
                                                className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg font-bold text-xs shadow-sm transition-all active:scale-95 whitespace-nowrap disabled:opacity-50"
                                            >
                                                {isSendingTest ? 'Sending...' : 'Send Test'}
                                            </button>
                                        </div>
                                    </div>
                                    </>
                                    )}
                                </div>

                                {/* Preview Card */}
                                <div className="space-y-2.5">
                                    <h4 className="text-xs font-bold text-slate-300 uppercase tracking-wider flex items-center gap-2">
                                        <Eye className={`w-4 h-4 ${channel === 'Telegram' ? 'text-sky-400' : 'text-[#25D366]'}`} />
                                        Message Preview
                                    </h4>
                                    {channel === 'Telegram' ? (
                                        <div className="bg-[#111318] border border-[#2D333B] rounded-2xl p-4 space-y-2">
                                            <div className="text-[10px] font-bold uppercase tracking-wider text-sky-400">
                                                Telegram Bot Text Broadcast
                                            </div>
                                            <div className="bg-[#1C1F26] border border-[#2D333B] rounded-xl p-3 text-xs text-slate-100 whitespace-pre-wrap break-words">
                                                {telegramMessage}
                                            </div>
                                        </div>
                                    ) : (
                                        <WhatsAppTemplatePreview
                                            template={activeTemplate}
                                            customVariables={renderedCustomVariables}
                                        />
                                    )}
                                </div>
                            </div>
                        </div>
                    )}
                </div>

                {/* Footer Controls */}
                <div className="px-4 py-3 sm:px-6 sm:py-4 border-t border-[#2D333B] bg-[#111318] flex flex-wrap items-center justify-between gap-2.5 sm:gap-3 shrink-0">
                    {currentStep > 1 ? (
                        <button
                            type="button"
                            onClick={handleBack}
                            className="min-h-[42px] sm:min-h-0 inline-flex items-center justify-center gap-1.5 px-3.5 sm:px-4 py-2 rounded-xl bg-[#1C1F26] border border-[#2D333B] hover:border-slate-500 text-xs font-semibold text-slate-300 hover:text-white whitespace-nowrap transition-all"
                        >
                            <ChevronLeft className="w-4 h-4 shrink-0" />
                            Back
                        </button>
                    ) : (
                        <div className="hidden sm:block" />
                    )}

                    <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 sm:gap-3 flex-1 sm:flex-initial justify-end">
                        <button
                            type="button"
                            onClick={() => handleSaveCampaign(true)}
                            className="flex-1 sm:flex-initial min-h-[42px] sm:min-h-0 px-3.5 sm:px-4 py-2 rounded-xl bg-[#1C1F26] border border-[#2D333B] hover:border-slate-500 text-xs font-semibold text-slate-300 hover:text-white whitespace-nowrap text-center transition-all"
                        >
                            Save as Draft
                        </button>

                        {currentStep < 3 ? (
                            <button
                                type="button"
                                onClick={handleNext}
                                className="flex-1 sm:flex-initial min-h-[42px] sm:min-h-0 inline-flex items-center justify-center gap-1.5 px-4 sm:px-5 py-2 rounded-xl bg-[#8B5CF6] hover:bg-[#7C3AED] text-xs font-semibold text-white whitespace-nowrap transition-all shadow-lg shadow-[#8B5CF6]/20"
                            >
                                Next Step
                                <ChevronRight className="w-4 h-4 shrink-0" />
                            </button>
                        ) : (
                            <button
                                type="button"
                                onClick={() => handleSaveCampaign(false)}
                                className="w-full sm:w-auto min-h-[42px] sm:min-h-0 inline-flex items-center justify-center gap-2 px-5 sm:px-6 py-2 rounded-xl bg-[#25D366] hover:bg-[#1EBE5D] text-xs font-bold text-white whitespace-nowrap transition-all shadow-lg shadow-[#25D366]/20"
                            >
                                <Send className="w-4 h-4 shrink-0" />
                                {scheduleType === 'SCHEDULED' ? 'Confirm & Schedule Campaign' : 'Confirm & Launch Campaign'}
                            </button>
                        )}
                    </div>
                </div>
            </div>
        </div>,
        document.body
    );
};

export default CampaignWizardModal;
