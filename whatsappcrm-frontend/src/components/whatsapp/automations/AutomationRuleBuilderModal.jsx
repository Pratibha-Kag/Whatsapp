import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import {
    X, Check, ChevronRight, ChevronLeft, Sparkles, Clock,
    FileText, AlertCircle, Zap, ShieldCheck, Eye, Users
} from 'lucide-react';
import useWhatsAppAutomationStore from '../../../store/useWhatsAppAutomationStore';
import useWhatsAppAudienceStore from '../../../store/useWhatsAppAudienceStore';
import useWhatsAppTemplateStore from '../../../store/useWhatsAppTemplateStore';
import useAppStore from '../../../store/useStore';
import { resolveScopedCustomerId } from '../../../lib/crmUtils';
import WhatsAppTemplateSelector from '../templates/WhatsAppTemplateSelector';
import WhatsAppTemplatePreview from '../templates/WhatsAppTemplatePreview';
import { toast } from '../../ui/Toast';

const TIMEZONE_OPTIONS = [
    'GMT+5:30 (IST - India)',
    'GMT+0:00 (UTC / London)',
    'GMT+4:00 (GST - Dubai)',
    'GMT-5:00 (EST - New York)',
    'GMT+8:00 (SGT / HKT)',
    'GMT+1:00 (CET - Berlin/Paris)'
];

const CRM_TRIGGERS = [
    {
        eventType: 'appointment.booked',
        label: 'Appointment Booked',
        description: 'Instant WhatsApp confirmation when a new appointment arrives.',
        triggerType: 'EXTERNAL_EVENT',
        defaultName: 'Appointment Booked Confirmation',
        suggestedCategory: 'Utility',
    },
    {
        eventType: 'appointment.reminder',
        label: '1-Day Appointment Reminder',
        description: 'Automatically reminds the contact 24 hours before their slot.',
        triggerType: 'EVENT_RELATIVE',
        defaultName: 'Appointment 1-Day Reminder',
        suggestedCategory: 'Utility',
    },
    {
        eventType: 'appointment.day_reminder',
        label: 'Same-Day Appointment Reminder',
        description: 'Morning / 2-hour reminder on the day of the appointment.',
        triggerType: 'EVENT_RELATIVE',
        defaultName: 'Appointment Same-Day Reminder',
        suggestedCategory: 'Utility',
    },
    {
        eventType: 'appointment.rescheduled',
        label: 'Appointment Rescheduled',
        description: 'Sends updated date/time and cancels older pending reminders.',
        triggerType: 'EXTERNAL_EVENT',
        defaultName: 'Appointment Reschedule Notice',
        suggestedCategory: 'Utility',
    },
    {
        eventType: 'appointment.cancelled',
        label: 'Appointment Cancelled',
        description: 'Confirms cancellation and stops pending appointment reminders.',
        triggerType: 'EXTERNAL_EVENT',
        defaultName: 'Appointment Cancellation Notice',
        suggestedCategory: 'Utility',
    },
    {
        eventType: 'payment.due',
        label: 'Payment Due Reminder',
        description: 'Sends invoice due reminder when triggered by billing software.',
        triggerType: 'EXTERNAL_EVENT',
        defaultName: 'Payment Due WhatsApp Reminder',
        suggestedCategory: 'Utility',
    },
    {
        eventType: 'payment.received',
        label: 'Payment Received Receipt',
        description: 'Confirms payment received and cancels pending due reminders.',
        triggerType: 'EXTERNAL_EVENT',
        defaultName: 'Payment Received Confirmation',
        suggestedCategory: 'Utility',
    },
    {
        eventType: 'birthday',
        label: 'Birthday Wish',
        description: 'Daily contact Date-of-Birth scan at your scheduled morning time.',
        triggerType: 'SCHEDULE_ANNUAL',
        defaultName: 'Contact Birthday Greeting',
        suggestedCategory: 'Marketing',
    },
    {
        eventType: 'lead.created',
        label: 'New Lead Welcome',
        description: 'Instant WhatsApp welcome message when a new lead is captured.',
        triggerType: 'EXTERNAL_EVENT',
        defaultName: 'New Lead Welcome Message',
        suggestedCategory: 'Marketing',
    },
];

const resolveTriggerMeta = (rule, preset) => {
    const condEvent = rule?.conditions?.eventType || rule?.type || preset?.id || '';
    const legacyMap = {
        appointment_reminder: 'appointment.reminder',
        appointment_reschedule: 'appointment.rescheduled',
        payment_reminder: 'payment.due',
        birthday: 'birthday',
    };
    const normalized = legacyMap[condEvent] || condEvent;
    return CRM_TRIGGERS.find((t) => t.eventType === normalized) || CRM_TRIGGERS[0];
};

const AutomationRuleBuilderModal = () => {
    const {
        isBuilderOpen,
        editingAutomation,
        selectedPreset,
        closeBuilder,
        createAutomation,
        updateAutomation,
    } = useWhatsAppAutomationStore();

    const { audiences, groups } = useWhatsAppAudienceStore();
    const { templates } = useWhatsAppTemplateStore();
    const { role, user, selectedAccount } = useAppStore();
    const scopedTenantId = resolveScopedCustomerId(role, selectedAccount, 'All', user);

    // 3-Step Flow: 1 = Name & Trigger, 2 = Select Template, 3 = Timing & Activate
    const [currentStep, setCurrentStep] = useState(1);
    const [selectedEventType, setSelectedEventType] = useState('appointment.booked');
    const [name, setName] = useState('');
    const [selectedGroup, setSelectedGroup] = useState('All Contacts');
    const [selectedTemplateId, setSelectedTemplateId] = useState(null);
    const [variableMappings, setVariableMappings] = useState({});
    const [scheduleTime, setScheduleTime] = useState('09:00');
    const [timezone, setTimezone] = useState('GMT+5:30 (IST - India)');
    const [isSaving, setIsSaving] = useState(false);
    const [errors, setErrors] = useState({});

    useEffect(() => {
        if (!isBuilderOpen) return;

        if (editingAutomation) {
            const meta = resolveTriggerMeta(editingAutomation, selectedPreset);
            setSelectedEventType(meta.eventType);
            setName(editingAutomation.name || meta.defaultName);
            setSelectedGroup(editingAutomation.audienceConfig?.group || 'All Contacts');
            setSelectedTemplateId(editingAutomation.templateId || null);

            const rawMap = editingAutomation.variableMappings;
            const mapObj = {};
            if (Array.isArray(rawMap)) {
                rawMap.forEach((m) => {
                    mapObj[m.key] = {
                        source: m.source || 'name',
                        customValue: m.customValue || '',
                        fallback: m.fallback || '',
                    };
                });
            } else if (rawMap && typeof rawMap === 'object') {
                Object.assign(mapObj, rawMap);
            }
            setVariableMappings(mapObj);

            const sched = editingAutomation.schedule || {};
            setScheduleTime(sched.time || '09:00');
            setTimezone(sched.timezone || 'GMT+5:30 (IST - India)');
            setCurrentStep(1);
            setErrors({});
            return;
        }

        const initialMeta = selectedPreset
            ? resolveTriggerMeta(null, selectedPreset)
            : CRM_TRIGGERS[0];
        setSelectedEventType(initialMeta.eventType);
        setName(initialMeta.defaultName);
        setSelectedGroup('All Contacts');

        const matchedTpl = templates.find(
            (t) => t.status === 'Approved' && t.category === initialMeta.suggestedCategory
        );
        setSelectedTemplateId(matchedTpl?.id || null);
        setVariableMappings({});
        setScheduleTime('09:00');
        setTimezone('GMT+5:30 (IST - India)');
        setCurrentStep(1);
        setErrors({});
    }, [editingAutomation, selectedPreset, isBuilderOpen, templates]);

    const activeTrigger =
        CRM_TRIGGERS.find((t) => t.eventType === selectedEventType) || CRM_TRIGGERS[0];
    const activeTemplate = templates.find((t) => t.id === selectedTemplateId);

    const templateVariableKeys = activeTemplate
        ? Array.from(
            new Set(
                ((activeTemplate.body || '').match(/\{\{(\d+)\}\}/g) || []).map((m) =>
                    m.replace(/\D/g, '')
                )
            )
        ).sort((a, b) => Number(a) - Number(b))
        : [];

    useEffect(() => {
        if (templateVariableKeys.length > 0) {
            setVariableMappings((prev) => {
                const next = { ...prev };
                templateVariableKeys.forEach((k) => {
                    if (!next[k]) {
                        next[k] = {
                            source: k === '1' ? 'name' : 'custom',
                            customValue: '',
                            fallback: k === '1' ? 'Customer' : '',
                        };
                    }
                });
                return next;
            });
        }
    }, [selectedTemplateId]);

    if (!isBuilderOpen) return null;

    const matchedAudience =
        selectedGroup === 'All Contacts'
            ? audiences
            : audiences.filter((a) => a.group === selectedGroup);

    const handleTriggerSelect = (trigger) => {
        const previousDefault = activeTrigger?.defaultName;
        setSelectedEventType(trigger.eventType);
        if (!name.trim() || name === previousDefault) {
            setName(trigger.defaultName);
        }
        if (!selectedTemplateId) {
            const matched = templates.find(
                (t) => t.status === 'Approved' && t.category === trigger.suggestedCategory
            );
            if (matched) setSelectedTemplateId(matched.id);
        }
    };

    const validateStep = (step) => {
        const newErrors = {};
        if (step === 1) {
            if (!name.trim()) newErrors.name = 'Automation rule name is required.';
        } else if (step === 2) {
            if (!selectedTemplateId) {
                newErrors.template = 'Please select an approved WhatsApp template.';
            } else {
                templateVariableKeys.forEach((k) => {
                    const m = variableMappings[k];
                    if (m?.source === 'custom' && !m.customValue?.trim()) {
                        newErrors[`var_${k}`] = `Please enter a value for {{${k}}}.`;
                    }
                });
            }
        }
        setErrors(newErrors);
        return Object.keys(newErrors).length === 0;
    };

    const handleNext = () => {
        if (validateStep(currentStep)) {
            setCurrentStep((prev) => Math.min(prev + 1, 3));
        }
    };

    const handleBack = () => {
        setErrors({});
        setCurrentStep((prev) => Math.max(prev - 1, 1));
    };

    const sampleRecipient = matchedAudience[0] || {
        name: 'Aarav Patel',
        phone: '+91 98765 43210',
    };
    const renderedCustomVariables = templateVariableKeys.map((k) => {
        const m = variableMappings[k] || {};
        let val = '';
        if (m.source === 'name') val = sampleRecipient.name || m.fallback || 'Customer';
        else if (m.source === 'phone') val = sampleRecipient.phone || m.fallback || '';
        else if (m.source === 'email') val = sampleRecipient.email || m.fallback || '';
        else if (m.source === 'city') val = sampleRecipient.city || m.fallback || '';
        else if (m.source === 'dob') val = sampleRecipient.dob || m.fallback || '';
        else val = m.customValue || m.fallback || `[Value {{${k}}}]`;
        return { key: k, sample: val };
    });

    const isScheduledTrigger = selectedEventType === 'birthday';
    const timingSummary = isScheduledTrigger
        ? `Daily DOB scan at ${scheduleTime} (${timezone.split(' ')[0]})`
        : `Automatic on '${activeTrigger.label}'`;

    const handleSave = async (statusToSave = 'Active') => {
        if (statusToSave === 'Active' && !validateStep(currentStep)) return;

        const mappingsRecord = {};
        templateVariableKeys.forEach((k) => {
            mappingsRecord[k] = {
                source: variableMappings[k]?.source || 'custom',
                customValue: variableMappings[k]?.customValue || '',
                fallback: variableMappings[k]?.fallback || '',
            };
        });

        const rulePayload = {
            ...(scopedTenantId && scopedTenantId !== 'All' && scopedTenantId !== '__unassigned__'
                ? { customerId: scopedTenantId }
                : {}),
            name: name.trim() || activeTrigger.defaultName,
            description: activeTrigger.description,
            type: activeTrigger.eventType,
            triggerType: activeTrigger.triggerType,
            conditions: {
                eventType: activeTrigger.eventType,
                timezone,
            },
            audienceConfig: isScheduledTrigger
                ? {
                    source: 'CRM_AUDIENCE',
                    group: selectedGroup,
                    targetCount: matchedAudience.length,
                }
                : {
                    source: 'EVENT_CONTACT',
                    group: 'Incoming Event Contact',
                },
            templateId: selectedTemplateId,
            templateName: activeTemplate?.name || 'WhatsApp Template',
            templateCategory: activeTemplate?.category || activeTrigger.suggestedCategory,
            templateSnapshot: activeTemplate
                ? {
                    header: activeTemplate.header,
                    body: activeTemplate.body,
                    footer: activeTemplate.footer,
                    buttons: activeTemplate.buttons,
                }
                : null,
            variableMappings: mappingsRecord,
            schedule: {
                time: scheduleTime,
                timezone,
                frequency: isScheduledTrigger ? 'Annual' : 'Event-driven',
                nextExecutionAt: timingSummary,
            },
            status: statusToSave,
        };

        setIsSaving(true);
        try {
            if (editingAutomation) {
                await updateAutomation(editingAutomation.id, rulePayload);
                toast.success(`Automation "${rulePayload.name}" updated.`);
            } else {
                await createAutomation(rulePayload);
                toast.success(`Automation "${rulePayload.name}" saved.`);
            }
            closeBuilder();
        } catch (err) {
            toast.error(err?.message || 'Failed to save automation rule.');
        } finally {
            setIsSaving(false);
        }
    };

    const wizardSteps = [
        { num: 1, label: 'Name & Trigger' },
        { num: 2, label: 'Select Template' },
        { num: 3, label: 'Timing & Activate' },
    ];
    const activeStepMeta = wizardSteps.find((s) => s.num === currentStep) || wizardSteps[0];

    return createPortal(
        <div
            className="glassmorphism-admin-root fixed inset-0 z-[9999] flex items-center justify-center p-3 sm:p-6 bg-[#0F2A4A]/35 sm:bg-[#0F2A4A]/18 backdrop-blur-md overflow-hidden"
            onClick={closeBuilder}
        >
            <div
                role="dialog"
                aria-modal="true"
                onClick={(e) => e.stopPropagation()}
                className="glass-modal-dialog bg-[#16181D] border border-[#2D333B] rounded-2xl w-full max-w-4xl shadow-2xl flex flex-col max-h-[88dvh] sm:max-h-[90dvh] overflow-hidden text-white"
            >
                {/* Header */}
                <div className="px-4 sm:px-6 py-3.5 sm:py-4 border-b border-[#2D333B] bg-[#111318] flex items-center justify-between gap-2.5 shrink-0">
                    <div className="min-w-0 flex-1">
                        <h2 className="text-[15px] sm:text-base font-bold text-white flex items-center gap-2 leading-snug">
                            <Zap className="w-4 h-4 sm:w-5 sm:h-5 text-[#8B5CF6] shrink-0" />
                            <span className="truncate">
                                {editingAutomation ? 'Edit Automation Rule' : 'Create Automation Rule'}
                            </span>
                        </h2>
                        <p className="hidden sm:block text-xs text-slate-400 mt-0.5">
                            3 simple steps: Name &amp; Trigger &bull; Select Template &bull; Timing &amp; Activate
                        </p>
                    </div>
                    <button
                        type="button"
                        onClick={closeBuilder}
                        aria-label="Close modal"
                        className="w-9 h-9 rounded-xl bg-[#1C1F26] border border-[#2D333B] flex items-center justify-center text-slate-400 hover:text-white hover:border-slate-500 transition-colors shrink-0"
                    >
                        <X className="w-4 h-4" />
                    </button>
                </div>

                {/* 3-Step Stepper */}
                <div className="px-4 sm:px-6 py-2.5 sm:py-3 bg-[#16181D] border-b border-[#2D333B] shrink-0">
                    <div className="md:hidden space-y-1.5">
                        <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="font-bold text-[#182B36] truncate">
                                Step {currentStep} of 3 —{' '}
                                <span className="text-[#0085F5]">{activeStepMeta.label}</span>
                            </span>
                            <span className="text-[11px] font-bold text-[#486581] shrink-0">
                                {Math.round((currentStep / 3) * 100)}%
                            </span>
                        </div>
                        <div className="w-full h-1.5 rounded-full bg-sky-100 overflow-hidden">
                            <div
                                className="h-full rounded-full bg-[#0085F5] transition-all duration-300"
                                style={{ width: `${(currentStep / 3) * 100}%` }}
                            />
                        </div>
                    </div>

                    <div className="hidden md:flex md:items-center md:justify-between">
                        {wizardSteps.map((step, idx) => {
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
                                        className={`flex items-center gap-2 text-xs font-medium transition-colors text-left ${
                                            isActive
                                                ? 'text-[#8B5CF6] font-bold'
                                                : isDone
                                                    ? 'text-emerald-400 cursor-pointer'
                                                    : 'text-slate-500 cursor-not-allowed'
                                        }`}
                                    >
                                        <div
                                            className={`w-6 h-6 rounded-full flex items-center justify-center text-[11px] font-bold border shrink-0 ${
                                                isActive
                                                    ? 'bg-[#8B5CF6] text-white border-[#8B5CF6]'
                                                    : isDone
                                                        ? 'bg-emerald-500/20 text-emerald-400 border-emerald-500/40'
                                                        : 'bg-[#1C1F26] text-slate-500 border-[#2D333B]'
                                            }`}
                                        >
                                            {isDone ? <Check className="w-3.5 h-3.5 stroke-[3]" /> : step.num}
                                        </div>
                                        <span>{step.label}</span>
                                    </button>
                                    {idx < 2 && (
                                        <div
                                            className={`h-[2px] flex-1 mx-4 ${
                                                currentStep > idx + 1 ? 'bg-emerald-500/40' : 'bg-[#2D333B]'
                                            }`}
                                        />
                                    )}
                                </React.Fragment>
                            );
                        })}
                    </div>
                </div>

                {/* Body Content */}
                <div className="p-4 sm:p-6 overflow-y-auto overscroll-contain space-y-5 flex-1 min-h-0">
                    {/* STEP 1: Rule Name & Trigger */}
                    {currentStep === 1 && (
                        <div className="space-y-5 max-w-3xl mx-auto">
                            <div>
                                <label className="block text-xs font-semibold text-slate-300 mb-2">
                                    Select Trigger Event
                                </label>
                                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5">
                                    {CRM_TRIGGERS.map((trigger) => {
                                        const isSelected = selectedEventType === trigger.eventType;
                                        return (
                                            <button
                                                key={trigger.eventType}
                                                type="button"
                                                onClick={() => handleTriggerSelect(trigger)}
                                                className={`p-3 rounded-xl border text-left transition-all ${
                                                    isSelected
                                                        ? 'bg-[#8B5CF6]/15 border-[#8B5CF6] ring-1 ring-[#8B5CF6]/30'
                                                        : 'bg-[#1C1F26] border-[#2D333B] hover:border-slate-500'
                                                }`}
                                            >
                                                <div className="flex items-center justify-between gap-2 mb-1">
                                                    <span className="text-xs font-bold text-white leading-snug">
                                                        {trigger.label}
                                                    </span>
                                                    {isSelected && (
                                                        <Check className="w-3.5 h-3.5 text-[#8B5CF6] shrink-0" />
                                                    )}
                                                </div>
                                                <p className="text-[11px] text-slate-400 leading-snug line-clamp-2">
                                                    {trigger.description}
                                                </p>
                                            </button>
                                        );
                                    })}
                                </div>
                            </div>

                            <div>
                                <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                                    Automation Rule Name <span className="text-rose-400">*</span>
                                </label>
                                <input
                                    type="text"
                                    value={name}
                                    onChange={(e) => {
                                        setName(e.target.value);
                                        if (errors.name) setErrors((prev) => ({ ...prev, name: null }));
                                    }}
                                    placeholder="e.g. Appointment 1-Day Reminder"
                                    className={`w-full min-h-[42px] bg-[#1C1F26] border rounded-xl px-3.5 py-2 text-xs text-white placeholder-slate-500 outline-none transition-all ${
                                        errors.name
                                            ? 'border-rose-500 ring-1 ring-rose-500/30'
                                            : 'border-[#2D333B] focus:border-[#8B5CF6]'
                                    }`}
                                />
                                {errors.name && (
                                    <p className="text-rose-400 text-[11px] mt-1 flex items-center gap-1">
                                        <AlertCircle className="w-3.5 h-3.5 shrink-0" /> {errors.name}
                                    </p>
                                )}
                            </div>
                        </div>
                    )}

                    {/* STEP 2: Select Template & Variable Mapping */}
                    {currentStep === 2 && (
                        <div className="space-y-5">
                            <div>
                                <h3 className="text-sm font-bold text-white mb-0.5">
                                    Step 2: Select Approved Meta Template &amp; Map Variables
                                </h3>
                                <p className="text-xs text-slate-400">
                                    Choose the WhatsApp template sent when{' '}
                                    <strong className="text-white">{activeTrigger.label}</strong> triggers.
                                </p>
                            </div>

                            <WhatsAppTemplateSelector
                                selectedTemplateId={selectedTemplateId}
                                onSelectTemplate={(tpl) => {
                                    setSelectedTemplateId(tpl.id);
                                    if (errors.template) setErrors((prev) => ({ ...prev, template: null }));
                                }}
                                approvedOnly={true}
                            />

                            {errors.template && (
                                <p className="text-rose-400 text-xs flex items-center gap-1.5">
                                    <AlertCircle className="w-4 h-4" /> {errors.template}
                                </p>
                            )}

                            {activeTemplate && (
                                <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 pt-4 border-t border-[#2D333B]">
                                    <div className="space-y-3">
                                        <div className="flex items-center justify-between">
                                            <h4 className="text-xs font-bold text-slate-300 uppercase tracking-wider flex items-center gap-1.5">
                                                <Sparkles className="w-3.5 h-3.5 text-[#8B5CF6]" />
                                                Dynamic Variables
                                            </h4>
                                            <span className="text-[11px] text-slate-500">
                                                {templateVariableKeys.length} detected
                                            </span>
                                        </div>

                                        {templateVariableKeys.length === 0 ? (
                                            <p className="text-xs text-slate-400 p-3 bg-[#111318] rounded-xl border border-[#2D333B]">
                                                No variable placeholders in this template.
                                            </p>
                                        ) : (
                                            <div className="space-y-2.5">
                                                {templateVariableKeys.map((k) => {
                                                    const currentMap = variableMappings[k] || {
                                                        source: 'custom',
                                                        customValue: '',
                                                        fallback: '',
                                                    };
                                                    const hasErr = errors[`var_${k}`];
                                                    return (
                                                        <div
                                                            key={k}
                                                            className="p-3 bg-[#111318] rounded-xl border border-[#2D333B] space-y-2"
                                                        >
                                                            <div className="flex items-center justify-between">
                                                                <span className="text-xs font-bold text-[#8B5CF6] font-mono">
                                                                    {`{{${k}}}`}
                                                                </span>
                                                                <div className="flex items-center gap-1.5">
                                                                    <button
                                                                        type="button"
                                                                        onClick={() =>
                                                                            setVariableMappings((prev) => ({
                                                                                ...prev,
                                                                                [k]: { ...prev[k], source: 'name' },
                                                                            }))
                                                                        }
                                                                        className={`px-2 py-0.5 rounded text-[11px] font-medium ${
                                                                            currentMap.source !== 'custom'
                                                                                ? 'bg-[#8B5CF6] text-white'
                                                                                : 'bg-[#1C1F26] text-slate-400 hover:text-white'
                                                                        }`}
                                                                    >
                                                                        Contact Field
                                                                    </button>
                                                                    <button
                                                                        type="button"
                                                                        onClick={() =>
                                                                            setVariableMappings((prev) => ({
                                                                                ...prev,
                                                                                [k]: { ...prev[k], source: 'custom' },
                                                                            }))
                                                                        }
                                                                        className={`px-2 py-0.5 rounded text-[11px] font-medium ${
                                                                            currentMap.source === 'custom'
                                                                                ? 'bg-[#8B5CF6] text-white'
                                                                                : 'bg-[#1C1F26] text-slate-400 hover:text-white'
                                                                        }`}
                                                                    >
                                                                        Static Text
                                                                    </button>
                                                                </div>
                                                            </div>

                                                            {currentMap.source !== 'custom' ? (
                                                                <div className="grid grid-cols-2 gap-2">
                                                                    <select
                                                                        value={currentMap.source}
                                                                        onChange={(e) =>
                                                                            setVariableMappings((prev) => ({
                                                                                ...prev,
                                                                                [k]: { ...prev[k], source: e.target.value },
                                                                            }))
                                                                        }
                                                                        className="w-full bg-[#1C1F26] border border-[#2D333B] rounded-lg px-2.5 py-1.5 text-xs text-white outline-none"
                                                                    >
                                                                        <option value="name">Customer Name</option>
                                                                        <option value="phone">Phone Number</option>
                                                                        <option value="email">Email Address</option>
                                                                        <option value="city">City / Country</option>
                                                                        <option value="dob">Date of Birth</option>
                                                                    </select>
                                                                    <input
                                                                        type="text"
                                                                        value={currentMap.fallback || ''}
                                                                        onChange={(e) =>
                                                                            setVariableMappings((prev) => ({
                                                                                ...prev,
                                                                                [k]: { ...prev[k], fallback: e.target.value },
                                                                            }))
                                                                        }
                                                                        placeholder="Fallback (e.g. Customer)"
                                                                        className="w-full bg-[#1C1F26] border border-[#2D333B] rounded-lg px-2.5 py-1.5 text-xs text-white outline-none"
                                                                    />
                                                                </div>
                                                            ) : (
                                                                <div>
                                                                    <input
                                                                        type="text"
                                                                        value={currentMap.customValue || ''}
                                                                        onChange={(e) => {
                                                                            const val = e.target.value;
                                                                            setVariableMappings((prev) => ({
                                                                                ...prev,
                                                                                [k]: { ...prev[k], customValue: val },
                                                                            }));
                                                                            if (hasErr) {
                                                                                setErrors((prev) => ({ ...prev, [`var_${k}`]: null }));
                                                                            }
                                                                        }}
                                                                        placeholder="Enter static text or event value"
                                                                        className={`w-full bg-[#1C1F26] border rounded-lg px-2.5 py-1.5 text-xs text-white outline-none ${
                                                                            hasErr
                                                                                ? 'border-rose-500'
                                                                                : 'border-[#2D333B] focus:border-[#8B5CF6]'
                                                                        }`}
                                                                    />
                                                                    {hasErr && (
                                                                        <p className="text-rose-400 text-[10px] mt-1">{hasErr}</p>
                                                                    )}
                                                                </div>
                                                            )}
                                                        </div>
                                                    );
                                                })}
                                            </div>
                                        )}
                                    </div>

                                    <div className="space-y-2.5">
                                        <h4 className="text-xs font-bold text-slate-300 uppercase tracking-wider flex items-center gap-1.5">
                                            <Eye className="w-3.5 h-3.5 text-[#25D366]" />
                                            Sample Message Preview
                                        </h4>
                                        <WhatsAppTemplatePreview
                                            template={activeTemplate}
                                            customVariables={renderedCustomVariables}
                                        />
                                    </div>
                                </div>
                            )}
                        </div>
                    )}

                    {/* STEP 3: Timing / Audience & Activate */}
                    {currentStep === 3 && (
                        <div className="space-y-5">
                            {isScheduledTrigger ? (
                                <div className="bg-[#111318] p-4 rounded-2xl border border-[#2D333B] grid grid-cols-1 sm:grid-cols-3 gap-4">
                                    <div>
                                        <label className="block text-xs font-semibold text-slate-300 mb-1.5 flex items-center gap-1.5">
                                            <Users className="w-3.5 h-3.5 text-[#8B5CF6]" />
                                            Target Contacts
                                        </label>
                                        <select
                                            value={selectedGroup}
                                            onChange={(e) => setSelectedGroup(e.target.value)}
                                            className="w-full bg-[#1C1F26] border border-[#2D333B] rounded-xl px-3 py-2 text-xs text-white outline-none"
                                        >
                                            {groups.map((g) => (
                                                <option key={g} value={g}>
                                                    {g}
                                                </option>
                                            ))}
                                        </select>
                                    </div>
                                    <div>
                                        <label className="block text-xs font-semibold text-slate-300 mb-1.5 flex items-center gap-1.5">
                                            <Clock className="w-3.5 h-3.5 text-[#8B5CF6]" />
                                            Daily Send Time
                                        </label>
                                        <input
                                            type="time"
                                            value={scheduleTime}
                                            onChange={(e) => setScheduleTime(e.target.value)}
                                            className="w-full bg-[#1C1F26] border border-[#2D333B] rounded-xl px-3 py-2 text-xs text-white outline-none"
                                        />
                                    </div>
                                    <div>
                                        <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                                            Timezone
                                        </label>
                                        <select
                                            value={timezone}
                                            onChange={(e) => setTimezone(e.target.value)}
                                            className="w-full bg-[#1C1F26] border border-[#2D333B] rounded-xl px-3 py-2 text-xs text-white outline-none"
                                        >
                                            {TIMEZONE_OPTIONS.map((tz) => (
                                                <option key={tz} value={tz}>
                                                    {tz}
                                                </option>
                                            ))}
                                        </select>
                                    </div>
                                </div>
                            ) : (
                                <div className="p-4 rounded-xl bg-[#111318] border border-[#2D333B] flex items-start gap-3 text-xs">
                                    <Zap className="w-4 h-4 text-[#8B5CF6] shrink-0 mt-0.5" />
                                    <div>
                                        <p className="font-bold text-white">Event-Driven Automatic Dispatch</p>
                                        <p className="text-slate-400 mt-0.5">
                                            Runs automatically for the contact associated with{' '}
                                            <strong className="text-white">{activeTrigger.label}</strong> ({activeTrigger.eventType}) via your CRM or connected software API.
                                        </p>
                                    </div>
                                </div>
                            )}

                            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                                <div className="space-y-3.5">
                                    <div className="bg-[#111318] p-4 rounded-2xl border border-[#2D333B] space-y-2.5 text-xs">
                                        <h4 className="font-bold text-slate-300 uppercase tracking-wider flex items-center gap-2">
                                            <FileText className="w-4 h-4 text-[#8B5CF6]" />
                                            Rule Summary
                                        </h4>
                                        <div className="divide-y divide-[#2D333B]/50">
                                            <div className="py-2 flex justify-between gap-3">
                                                <span className="text-slate-400">Rule Name:</span>
                                                <span className="font-semibold text-white text-right">{name}</span>
                                            </div>
                                            <div className="py-2 flex justify-between gap-3">
                                                <span className="text-slate-400">Trigger Event:</span>
                                                <span className="px-2 py-0.5 rounded bg-[#8B5CF6]/20 text-[#8B5CF6] font-semibold text-[11px]">
                                                    {activeTrigger.label}
                                                </span>
                                            </div>
                                            <div className="py-2 flex justify-between gap-3">
                                                <span className="text-slate-400">Template:</span>
                                                <span className="font-semibold text-[#25D366] text-right">
                                                    {activeTemplate?.name}
                                                </span>
                                            </div>
                                            <div className="py-2 flex justify-between gap-3">
                                                <span className="text-slate-400">Timing:</span>
                                                <span className="font-semibold text-white text-right">
                                                    {timingSummary}
                                                </span>
                                            </div>
                                        </div>
                                    </div>

                                    <div className="bg-emerald-500/10 p-3.5 rounded-xl border border-emerald-500/20 text-xs text-emerald-300 flex items-start gap-2">
                                        <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                                        <p className="text-[11px] text-emerald-300/90">
                                            Duplicate prevention &amp; automatic reminder cancellation on reschedule/cancel/payment are active.
                                        </p>
                                    </div>
                                </div>

                                <div className="space-y-2.5">
                                    <h4 className="text-xs font-bold text-slate-300 uppercase tracking-wider flex items-center gap-2">
                                        <Eye className="w-4 h-4 text-[#25D366]" />
                                        WhatsApp Message Preview
                                    </h4>
                                    <WhatsAppTemplatePreview
                                        template={activeTemplate}
                                        customVariables={renderedCustomVariables}
                                    />
                                </div>
                            </div>
                        </div>
                    )}
                </div>

                {/* Footer Controls */}
                <div className="px-4 sm:px-6 py-3 sm:py-4 border-t border-[#2D333B] bg-[#111318] flex items-center justify-between gap-2 sm:gap-3 shrink-0">
                    {currentStep > 1 ? (
                        <button
                            type="button"
                            onClick={handleBack}
                            disabled={isSaving}
                            className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#1C1F26] border border-[#2D333B] hover:border-slate-500 text-xs font-semibold text-slate-300 hover:text-white transition-all"
                        >
                            <ChevronLeft className="w-4 h-4" />
                            <span>Back</span>
                        </button>
                    ) : (
                        <div />
                    )}

                    <div className="flex items-center gap-2 sm:gap-3">
                        <button
                            type="button"
                            disabled={isSaving}
                            onClick={() => handleSave('Draft')}
                            className="min-h-[40px] px-3.5 py-2 rounded-xl bg-[#1C1F26] border border-[#2D333B] hover:border-slate-500 text-xs font-semibold text-slate-300 hover:text-white transition-all disabled:opacity-50"
                        >
                            Save as Draft
                        </button>

                        {currentStep < 3 ? (
                            <button
                                type="button"
                                onClick={handleNext}
                                className="min-h-[40px] inline-flex items-center gap-1.5 px-4 sm:px-5 py-2 rounded-xl bg-[#8B5CF6] hover:bg-[#7C3AED] text-xs font-semibold text-white transition-all shadow-lg shadow-[#8B5CF6]/20"
                            >
                                <span>Next Step</span>
                                <ChevronRight className="w-4 h-4" />
                            </button>
                        ) : (
                            <button
                                type="button"
                                disabled={isSaving}
                                onClick={() => handleSave('Active')}
                                className="min-h-[40px] inline-flex items-center gap-1.5 px-4 sm:px-5 py-2 rounded-xl bg-[#25D366] hover:bg-[#1EBE5D] text-xs font-bold text-white transition-all shadow-lg shadow-[#25D366]/20 disabled:opacity-50"
                            >
                                <Zap className="w-4 h-4" />
                                <span>{isSaving ? 'Saving...' : 'Activate Rule'}</span>
                            </button>
                        )}
                    </div>
                </div>
            </div>
        </div>,
        document.body
    );
};

export default AutomationRuleBuilderModal;
