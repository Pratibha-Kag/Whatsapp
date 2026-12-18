import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import {
    X, Play, Save, Plus, Trash2, Zap, Filter, Clock,
    MessageSquare, GitBranch, Globe, Webhook, CheckCircle2,
    AlertCircle, Link2, Sparkles
} from 'lucide-react';
import useWhatsAppAutomationStore from '../../../store/useWhatsAppAutomationStore';
import useWhatsAppTemplateStore from '../../../store/useWhatsAppTemplateStore';
import { toast } from '../../ui/Toast';

const NODE_PALETTE = [
    { type: 'trigger', label: 'Trigger', desc: 'Event or schedule entry', color: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300', icon: Zap },
    { type: 'filter', label: 'Filter Condition', desc: 'True / False branch', color: 'border-sky-500/40 bg-sky-500/10 text-sky-300', icon: Filter },
    { type: 'delay', label: 'Delay', desc: 'Wait before next step', color: 'border-amber-500/40 bg-amber-500/10 text-amber-300', icon: Clock },
    { type: 'action', label: 'WhatsApp Action', desc: 'Send template or text', color: 'border-[#25D366]/40 bg-[#25D366]/10 text-[#25D366]', icon: MessageSquare },
    { type: 'branch', label: 'Reply / Button Branch', desc: 'Match keyword or button', color: 'border-[#8B5CF6]/40 bg-[#8B5CF6]/10 text-[#C4B5FD]', icon: GitBranch },
    { type: 'http', label: 'HTTP Request', desc: 'Call external REST API', color: 'border-indigo-500/40 bg-indigo-500/10 text-indigo-300', icon: Globe },
    { type: 'webhook', label: 'Outbound Webhook', desc: 'Signed POST webhook', color: 'border-rose-500/40 bg-rose-500/10 text-rose-300', icon: Webhook },
];

const DEFAULT_GRAPH = {
    version: 1,
    nodes: [
        {
            id: 'node-trigger-1',
            type: 'trigger',
            label: 'New Lead Trigger',
            position: { x: 40, y: 80 },
            config: { eventType: 'lead.created' },
        },
        {
            id: 'node-action-1',
            type: 'action',
            label: 'Send Welcome Message',
            position: { x: 320, y: 80 },
            config: { message: 'Hi {{name}}, thanks for connecting with us!' },
        },
    ],
    edges: [
        { id: 'edge-1', source: 'node-trigger-1', target: 'node-action-1', condition: 'default' },
    ],
};

function defaultConfigForType(type) {
    switch (type) {
        case 'trigger': return { eventType: 'lead.created' };
        case 'filter': return { field: 'phone', operator: 'exists', value: '' };
        case 'delay': return { delayMinutes: 5 };
        case 'action': return { templateId: '', message: 'Hi {{name}}, following up on your inquiry!' };
        case 'branch': return { keywords: 'yes, confirm, interested' };
        case 'http': return { method: 'POST', url: 'https://api.example.com/webhook', bodyTemplate: '{"name":"{{name}}","phone":"{{phone}}"}' };
        case 'webhook': return { url: 'https://hooks.example.com/crm', secret: '', bodyTemplate: '{"event":"workflow","name":"{{name}}","phone":"{{phone}}"}' };
        default: return {};
    }
}

const VisualWorkflowBuilderModal = ({ isOpen, onClose, editingAutomation = null, scopedCustomerId = null }) => {
    const { createAutomation, updateAutomation, executeWorkflow } = useWhatsAppAutomationStore();
    const { templates } = useWhatsAppTemplateStore();

    const [name, setName] = useState('Visual WhatsApp Workflow');
    const [description, setDescription] = useState('');
    const [status, setStatus] = useState('Active');
    const [nodes, setNodes] = useState(DEFAULT_GRAPH.nodes);
    const [edges, setEdges] = useState(DEFAULT_GRAPH.edges);
    const [selectedNodeId, setSelectedNodeId] = useState('node-trigger-1');
    const [connectingFrom, setConnectingFrom] = useState(null); // { nodeId, condition }
    const [draggingNodeId, setDraggingNodeId] = useState(null);
    const [dragOffset, setDragOffset] = useState({ x: 0, y: 0 });
    const [isSaving, setIsSaving] = useState(false);
    const [isExecuting, setIsExecuting] = useState(false);
    const [testPhone, setTestPhone] = useState('+919876543210');
    const [testName, setTestName] = useState('Test Customer');
    const [testReply, setTestReply] = useState('');
    const [executionTrace, setExecutionTrace] = useState(null);

    const canvasRef = useRef(null);

    useEffect(() => {
        if (!isOpen) return;
        setExecutionTrace(null);
        setConnectingFrom(null);
        if (editingAutomation) {
            setName(editingAutomation.name || 'Visual Workflow');
            setDescription(editingAutomation.description || '');
            setStatus(editingAutomation.status || 'Active');
            const graph = editingAutomation.conditions?.workflowGraph;
            if (graph && Array.isArray(graph.nodes) && graph.nodes.length > 0) {
                setNodes(graph.nodes);
                setEdges(Array.isArray(graph.edges) ? graph.edges : []);
                setSelectedNodeId(graph.nodes[0].id);
            } else {
                setNodes(DEFAULT_GRAPH.nodes);
                setEdges(DEFAULT_GRAPH.edges);
                setSelectedNodeId(DEFAULT_GRAPH.nodes[0].id);
            }
        } else {
            setName('Visual WhatsApp Workflow');
            setDescription('');
            setStatus('Active');
            setNodes(DEFAULT_GRAPH.nodes);
            setEdges(DEFAULT_GRAPH.edges);
            setSelectedNodeId(DEFAULT_GRAPH.nodes[0].id);
        }
    }, [isOpen, editingAutomation]);

    if (!isOpen) return null;

    const selectedNode = nodes.find((n) => n.id === selectedNodeId) || null;

    const addNode = (type, pos = null) => {
        const meta = NODE_PALETTE.find((p) => p.type === type);
        const id = `node-${type}-${Date.now().toString(36)}`;
        const position = pos || {
            x: 60 + ((nodes.length * 40) % 420),
            y: 60 + ((nodes.length * 50) % 260),
        };
        const nextNode = {
            id,
            type,
            label: meta?.label || type,
            position,
            config: defaultConfigForType(type),
        };
        setNodes((prev) => [...prev, nextNode]);
        setSelectedNodeId(id);
    };

    const handleCanvasDrop = (e) => {
        e.preventDefault();
        const paletteType = e.dataTransfer.getData('application/wcrm-node-type');
        if (!paletteType || !canvasRef.current) return;
        const rect = canvasRef.current.getBoundingClientRect();
        const x = Math.max(16, Math.round(e.clientX - rect.left + canvasRef.current.scrollLeft - 95));
        const y = Math.max(16, Math.round(e.clientY - rect.top + canvasRef.current.scrollTop - 35));
        addNode(paletteType, { x, y });
    };

    const handleNodeMouseDown = (e, node) => {
        if (e.target.closest('button')) return;
        const rect = canvasRef.current?.getBoundingClientRect();
        if (!rect) return;
        setSelectedNodeId(node.id);
        setDraggingNodeId(node.id);
        setDragOffset({
            x: e.clientX - rect.left - (node.position?.x || 0),
            y: e.clientY - rect.top - (node.position?.y || 0),
        });
    };

    const handleCanvasMouseMove = (e) => {
        if (!draggingNodeId || !canvasRef.current) return;
        const rect = canvasRef.current.getBoundingClientRect();
        const x = Math.max(8, Math.round(e.clientX - rect.left - dragOffset.x));
        const y = Math.max(8, Math.round(e.clientY - rect.top - dragOffset.y));
        setNodes((prev) =>
            prev.map((n) => (n.id === draggingNodeId ? { ...n, position: { x, y } } : n))
        );
    };

    const handleCanvasMouseUp = () => {
        setDraggingNodeId(null);
    };

    const updateSelectedNode = (patch) => {
        if (!selectedNode) return;
        setNodes((prev) =>
            prev.map((n) => (n.id === selectedNode.id ? { ...n, ...patch } : n))
        );
    };

    const updateSelectedConfig = (key, value) => {
        if (!selectedNode) return;
        setNodes((prev) =>
            prev.map((n) =>
                n.id === selectedNode.id ? { ...n, config: { ...(n.config || {}), [key]: value } } : n
            )
        );
    };

    const deleteNode = (nodeId) => {
        setNodes((prev) => prev.filter((n) => n.id !== nodeId));
        setEdges((prev) => prev.filter((ed) => ed.source !== nodeId && ed.target !== nodeId));
        if (selectedNodeId === nodeId) setSelectedNodeId(null);
    };

    const startOrCompleteConnect = (targetNodeId, condition = 'default', asSource = false) => {
        if (asSource) {
            setConnectingFrom({ nodeId: targetNodeId, condition });
            return;
        }
        if (!connectingFrom) return;
        if (connectingFrom.nodeId === targetNodeId) {
            setConnectingFrom(null);
            return;
        }
        const edgeId = `edge-${Date.now().toString(36)}`;
        setEdges((prev) => [
            ...prev.filter(
                (e) => !(e.source === connectingFrom.nodeId && e.condition === connectingFrom.condition)
            ),
            {
                id: edgeId,
                source: connectingFrom.nodeId,
                target: targetNodeId,
                condition: connectingFrom.condition,
            },
        ]);
        setConnectingFrom(null);
    };

    const validateGraph = () => {
        if (!name.trim() || name.trim().length < 2) return 'Workflow name must be at least 2 characters.';
        if (!nodes.some((n) => n.type === 'trigger')) return 'Workflow must include at least one Trigger node.';
        for (const node of nodes) {
            if ((node.type === 'http' || node.type === 'webhook')) {
                const u = String(node.config?.url || '').trim();
                if (!u.startsWith('http://') && !u.startsWith('https://')) {
                    return `Node "${node.label}" requires a valid http(s):// URL.`;
                }
            }
        }
        return null;
    };

    const buildWorkflowPayload = () => ({
        ...(scopedCustomerId && scopedCustomerId !== 'All' && scopedCustomerId !== '__unassigned__'
            ? { customerId: scopedCustomerId }
            : {}),
        name: name.trim(),
        description: description.trim() || 'Visual drag-and-drop workflow',
        type: 'visual_workflow',
        triggerType: 'EXTERNAL_EVENT',
        status,
        conditions: {
            workflowGraph: {
                version: 1,
                nodes,
                edges,
            },
        },
    });

    const handleSave = async () => {
        const errMsg = validateGraph();
        if (errMsg) {
            toast.error(errMsg);
            return null;
        }
        setIsSaving(true);
        try {
            const payload = buildWorkflowPayload();
            const saved = editingAutomation?.id
                ? await updateAutomation(editingAutomation.id, payload)
                : await createAutomation(payload);
            toast.success('Visual workflow saved.');
            return saved;
        } catch (err) {
            toast.error(err?.message || 'Failed to save workflow');
            return null;
        } finally {
            setIsSaving(false);
        }
    };

    const handleSaveAndExecuteTest = async () => {
        if (!testPhone.trim()) {
            toast.error('Enter a test phone number to execute.');
            return;
        }
        const saved = await handleSave();
        const targetId = saved?.id || editingAutomation?.id;
        if (!targetId) return;
        setIsExecuting(true);
        try {
            const res = await executeWorkflow(targetId, {
                recipientName: testName.trim() || 'Test Customer',
                recipientPhone: testPhone.trim(),
                ...(testReply.trim() ? { replyText: testReply.trim() } : {}),
                isTest: true,
            });
            setExecutionTrace(res);
            toast.success(`Workflow executed (${res?.status || 'Success'})`);
        } catch (err) {
            toast.error(err?.message || 'Workflow execution failed');
        } finally {
            setIsExecuting(false);
        }
    };

    const getOutPorts = (type) => {
        if (type === 'filter') return ['true', 'false'];
        if (type === 'branch') return ['matched', 'fallback'];
        return ['default'];
    };

    return createPortal(
        <div className="fixed inset-0 z-[110] bg-black/80 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4">
            <div className="w-full max-w-[1360px] h-[92vh] bg-[#16181D] border border-[#2D333B] rounded-2xl shadow-2xl flex flex-col overflow-hidden text-white">
                {/* Top Toolbar */}
                <div className="px-4 py-3 border-b border-[#2D333B] bg-[#111318] flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                        <div className="p-2 rounded-xl bg-[#8B5CF6]/20 border border-[#8B5CF6]/40 text-[#C4B5FD]">
                            <Sparkles className="w-4 h-4" />
                        </div>
                        <div className="min-w-0">
                            <input
                                type="text"
                                value={name}
                                onChange={(e) => setName(e.target.value)}
                                className="bg-transparent text-sm font-bold text-white outline-none border-b border-transparent focus:border-[#8B5CF6] w-56 sm:w-72"
                                placeholder="Workflow Name"
                            />
                            <p className="text-[11px] text-slate-400">Drag nodes onto the canvas, connect branches, save &amp; execute</p>
                        </div>
                    </div>

                    <div className="flex items-center gap-2">
                        <select
                            value={status}
                            onChange={(e) => setStatus(e.target.value)}
                            className="bg-[#1C1F26] border border-[#2D333B] rounded-lg px-2.5 py-1.5 text-xs text-white outline-none"
                        >
                            <option value="Active">Active</option>
                            <option value="Draft">Draft</option>
                            <option value="Paused">Paused</option>
                        </select>
                        <button
                            type="button"
                            disabled={isSaving}
                            onClick={handleSave}
                            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#8B5CF6] hover:bg-[#7C3AED] text-xs font-bold text-white disabled:opacity-50"
                        >
                            <Save className="w-3.5 h-3.5" />
                            <span>{isSaving ? 'Saving...' : 'Save Workflow'}</span>
                        </button>
                        <button
                            type="button"
                            onClick={onClose}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/5"
                        >
                            <X className="w-4 h-4" />
                        </button>
                    </div>
                </div>

                {/* Main 3-Pane Workspace */}
                <div className="flex-1 grid grid-cols-1 lg:grid-cols-12 min-h-0 overflow-hidden">
                    {/* Left Node Palette */}
                    <div className="lg:col-span-2 border-b lg:border-b-0 lg:border-r border-[#2D333B] bg-[#111318] p-3 space-y-2 overflow-y-auto">
                        <p className="text-[10px] font-black uppercase tracking-wider text-slate-400">Node Palette (Drag or Click)</p>
                        <div className="grid grid-cols-2 lg:grid-cols-1 gap-2">
                            {NODE_PALETTE.map((item) => {
                                const Icon = item.icon;
                                return (
                                    <div
                                        key={item.type}
                                        draggable
                                        onDragStart={(e) => e.dataTransfer.setData('application/wcrm-node-type', item.type)}
                                        onClick={() => addNode(item.type)}
                                        className={`p-2.5 rounded-xl border cursor-grab active:cursor-grabbing transition hover:brightness-110 ${item.color}`}
                                    >
                                        <div className="flex items-center gap-2 text-xs font-bold">
                                            <Icon className="w-3.5 h-3.5 shrink-0" />
                                            <span className="truncate">{item.label}</span>
                                        </div>
                                        <p className="text-[10px] opacity-80 mt-0.5 truncate">{item.desc}</p>
                                    </div>
                                );
                            })}
                        </div>
                    </div>

                    {/* Center Drag-and-Drop Canvas */}
                    <div
                        ref={canvasRef}
                        onDragOver={(e) => e.preventDefault()}
                        onDrop={handleCanvasDrop}
                        onMouseMove={handleCanvasMouseMove}
                        onMouseUp={handleCanvasMouseUp}
                        className="lg:col-span-7 relative bg-[#0D0F13] overflow-auto min-h-[340px]"
                        style={{
                            backgroundImage: 'radial-gradient(rgba(148,163,184,0.16) 1px, transparent 1px)',
                            backgroundSize: '20px 20px',
                        }}
                    >
                        {connectingFrom && (
                            <div className="sticky top-2 left-2 z-20 inline-flex items-center gap-2 m-2 px-3 py-1 rounded-full bg-[#8B5CF6] text-xs font-bold text-white shadow-lg">
                                <Link2 className="w-3.5 h-3.5" />
                                <span>Click target node to connect ({connectingFrom.condition})</span>
                                <button type="button" onClick={() => setConnectingFrom(null)} className="underline ml-1">Cancel</button>
                            </div>
                        )}

                        {/* SVG Edges */}
                        <svg className="absolute inset-0 w-[1400px] h-[900px] pointer-events-none">
                            {edges.map((edge) => {
                                const src = nodes.find((n) => n.id === edge.source);
                                const tgt = nodes.find((n) => n.id === edge.target);
                                if (!src || !tgt) return null;
                                const x1 = (src.position?.x || 0) + 190;
                                const y1 = (src.position?.y || 0) + 42;
                                const x2 = tgt.position?.x || 0;
                                const y2 = (tgt.position?.y || 0) + 42;
                                const mx = (x1 + x2) / 2;
                                const color =
                                    edge.condition === 'false' || edge.condition === 'fallback'
                                        ? '#F59E0B'
                                        : edge.condition === 'true' || edge.condition === 'matched'
                                        ? '#10B981'
                                        : '#8B5CF6';
                                return (
                                    <g key={edge.id}>
                                        <path
                                            d={`M ${x1} ${y1} C ${mx} ${y1}, ${mx} ${y2}, ${x2} ${y2}`}
                                            fill="none"
                                            stroke={color}
                                            strokeWidth="2"
                                        />
                                        {edge.condition !== 'default' && (
                                            <text x={mx} y={(y1 + y2) / 2 - 6} fill={color} fontSize="10" fontWeight="bold" textAnchor="middle">
                                                {edge.condition}
                                            </text>
                                        )}
                                    </g>
                                );
                            })}
                        </svg>

                        {/* Nodes */}
                        <div className="relative w-[1400px] h-[900px]">
                            {nodes.map((node) => {
                                const meta = NODE_PALETTE.find((p) => p.type === node.type) || NODE_PALETTE[0];
                                const Icon = meta.icon;
                                const isSelected = node.id === selectedNodeId;
                                const outPorts = getOutPorts(node.type);
                                return (
                                    <div
                                        key={node.id}
                                        onMouseDown={(e) => handleNodeMouseDown(e, node)}
                                        onClick={() => {
                                            if (connectingFrom) {
                                                startOrCompleteConnect(node.id, 'default', false);
                                            } else {
                                                setSelectedNodeId(node.id);
                                            }
                                        }}
                                        style={{
                                            left: `${node.position?.x || 0}px`,
                                            top: `${node.position?.y || 0}px`,
                                        }}
                                        className={`absolute w-[195px] rounded-xl bg-[#16181D] border p-2.5 shadow-lg cursor-move select-none transition ${
                                            isSelected ? 'border-[#8B5CF6] ring-2 ring-[#8B5CF6]/30' : 'border-[#2D333B] hover:border-slate-500'
                                        }`}
                                    >
                                        <div className="flex items-center justify-between gap-1.5">
                                            <span className={`inline-flex items-center gap-1 text-[10px] font-black uppercase tracking-wider px-1.5 py-0.5 rounded ${meta.color}`}>
                                                <Icon className="w-3 h-3" />
                                                {node.type}
                                            </span>
                                            {nodes.length > 1 && (
                                                <button
                                                    type="button"
                                                    onClick={() => deleteNode(node.id)}
                                                    className="p-1 text-slate-500 hover:text-rose-400"
                                                    title="Delete node"
                                                >
                                                    <Trash2 className="w-3 h-3" />
                                                </button>
                                            )}
                                        </div>
                                        <p className="text-xs font-bold text-white mt-1.5 truncate">{node.label}</p>
                                        <div className="flex flex-wrap gap-1 mt-2 pt-1.5 border-t border-[#2D333B]">
                                            {outPorts.map((cond) => (
                                                <button
                                                    key={cond}
                                                    type="button"
                                                    onClick={(e) => {
                                                        e.stopPropagation();
                                                        startOrCompleteConnect(node.id, cond, true);
                                                    }}
                                                    className="px-1.5 py-0.5 rounded bg-[#1C1F26] hover:bg-[#8B5CF6]/30 border border-[#2D333B] text-[10px] font-semibold text-slate-300"
                                                >
                                                    + {cond}
                                                </button>
                                            ))}
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    </div>

                    {/* Right Inspector + Test Execution */}
                    <div className="lg:col-span-3 border-t lg:border-t-0 lg:border-l border-[#2D333B] bg-[#111318] p-3.5 space-y-4 overflow-y-auto">
                        {selectedNode ? (
                            <div className="space-y-3">
                                <p className="text-[10px] font-black uppercase tracking-wider text-slate-400">Node Inspector</p>
                                <div>
                                    <label className="block text-[11px] text-slate-400 mb-1">Node Label</label>
                                    <input
                                        type="text"
                                        value={selectedNode.label}
                                        onChange={(e) => updateSelectedNode({ label: e.target.value })}
                                        className="w-full bg-[#1C1F26] border border-[#2D333B] rounded-lg px-2.5 py-1.5 text-xs text-white outline-none focus:border-[#8B5CF6]"
                                    />
                                </div>

                                {selectedNode.type === 'trigger' && (
                                    <div>
                                        <label className="block text-[11px] text-slate-400 mb-1">Trigger Event</label>
                                        <select
                                            value={selectedNode.config?.eventType || 'lead.created'}
                                            onChange={(e) => updateSelectedConfig('eventType', e.target.value)}
                                            className="w-full bg-[#1C1F26] border border-[#2D333B] rounded-lg px-2.5 py-1.5 text-xs text-white outline-none"
                                        >
                                            <option value="lead.created">New Lead Created</option>
                                            <option value="inbound.message">Inbound WhatsApp Message</option>
                                            <option value="appointment.booked">Appointment Booked</option>
                                            <option value="payment.due">Payment Due</option>
                                            <option value="webhook.inbound">External Webhook</option>
                                        </select>
                                    </div>
                                )}

                                {selectedNode.type === 'filter' && (
                                    <div className="space-y-2">
                                        <label className="block text-[11px] text-slate-400">Filter Field / Operator / Value</label>
                                        <input
                                            type="text"
                                            value={selectedNode.config?.field || 'phone'}
                                            onChange={(e) => updateSelectedConfig('field', e.target.value)}
                                            placeholder="field (e.g. name, phone)"
                                            className="w-full bg-[#1C1F26] border border-[#2D333B] rounded-lg px-2.5 py-1.5 text-xs text-white outline-none"
                                        />
                                        <select
                                            value={selectedNode.config?.operator || 'exists'}
                                            onChange={(e) => updateSelectedConfig('operator', e.target.value)}
                                            className="w-full bg-[#1C1F26] border border-[#2D333B] rounded-lg px-2.5 py-1.5 text-xs text-white outline-none"
                                        >
                                            <option value="exists">Exists</option>
                                            <option value="equals">Equals</option>
                                            <option value="not_equals">Not Equals</option>
                                            <option value="contains">Contains</option>
                                        </select>
                                        <input
                                            type="text"
                                            value={selectedNode.config?.value || ''}
                                            onChange={(e) => updateSelectedConfig('value', e.target.value)}
                                            placeholder="Comparison value"
                                            className="w-full bg-[#1C1F26] border border-[#2D333B] rounded-lg px-2.5 py-1.5 text-xs text-white outline-none"
                                        />
                                    </div>
                                )}

                                {selectedNode.type === 'delay' && (
                                    <div>
                                        <label className="block text-[11px] text-slate-400 mb-1">Delay (minutes)</label>
                                        <input
                                            type="number"
                                            min="0"
                                            value={selectedNode.config?.delayMinutes ?? 5}
                                            onChange={(e) => updateSelectedConfig('delayMinutes', Number(e.target.value))}
                                            className="w-full bg-[#1C1F26] border border-[#2D333B] rounded-lg px-2.5 py-1.5 text-xs text-white outline-none"
                                        />
                                    </div>
                                )}

                                {selectedNode.type === 'branch' && (
                                    <div>
                                        <label className="block text-[11px] text-slate-400 mb-1">Match Keywords / Button Payloads (comma-separated)</label>
                                        <input
                                            type="text"
                                            value={selectedNode.config?.keywords || ''}
                                            onChange={(e) => updateSelectedConfig('keywords', e.target.value)}
                                            placeholder="yes, confirm, book"
                                            className="w-full bg-[#1C1F26] border border-[#2D333B] rounded-lg px-2.5 py-1.5 text-xs text-white outline-none"
                                        />
                                    </div>
                                )}

                                {selectedNode.type === 'action' && (
                                    <div className="space-y-2">
                                        <label className="block text-[11px] text-slate-400">WhatsApp Template (Optional)</label>
                                        <select
                                            value={selectedNode.config?.templateId || ''}
                                            onChange={(e) => updateSelectedConfig('templateId', e.target.value)}
                                            className="w-full bg-[#1C1F26] border border-[#2D333B] rounded-lg px-2.5 py-1.5 text-xs text-white outline-none"
                                        >
                                            <option value="">Direct Text Message</option>
                                            {templates.map((t) => (
                                                <option key={t.id} value={t.id}>{t.name}</option>
                                            ))}
                                        </select>
                                        <label className="block text-[11px] text-slate-400">Message Body</label>
                                        <textarea
                                            rows={3}
                                            value={selectedNode.config?.message || ''}
                                            onChange={(e) => updateSelectedConfig('message', e.target.value)}
                                            className="w-full bg-[#1C1F26] border border-[#2D333B] rounded-lg p-2 text-xs text-white outline-none"
                                        />
                                    </div>
                                )}

                                {(selectedNode.type === 'http' || selectedNode.type === 'webhook') && (
                                    <div className="space-y-2">
                                        {selectedNode.type === 'http' && (
                                            <select
                                                value={selectedNode.config?.method || 'POST'}
                                                onChange={(e) => updateSelectedConfig('method', e.target.value)}
                                                className="w-full bg-[#1C1F26] border border-[#2D333B] rounded-lg px-2.5 py-1.5 text-xs text-white outline-none"
                                            >
                                                <option value="POST">POST</option>
                                                <option value="GET">GET</option>
                                                <option value="PUT">PUT</option>
                                                <option value="PATCH">PATCH</option>
                                            </select>
                                        )}
                                        <input
                                            type="url"
                                            value={selectedNode.config?.url || ''}
                                            onChange={(e) => updateSelectedConfig('url', e.target.value)}
                                            placeholder="https://api.example.com/endpoint"
                                            className="w-full bg-[#1C1F26] border border-[#2D333B] rounded-lg px-2.5 py-1.5 text-xs text-white font-mono outline-none"
                                        />
                                        {selectedNode.type === 'webhook' && (
                                            <input
                                                type="text"
                                                value={selectedNode.config?.secret || ''}
                                                onChange={(e) => updateSelectedConfig('secret', e.target.value)}
                                                placeholder="Optional HMAC Secret"
                                                className="w-full bg-[#1C1F26] border border-[#2D333B] rounded-lg px-2.5 py-1.5 text-xs text-white font-mono outline-none"
                                            />
                                        )}
                                        <textarea
                                            rows={3}
                                            value={selectedNode.config?.bodyTemplate || ''}
                                            onChange={(e) => updateSelectedConfig('bodyTemplate', e.target.value)}
                                            placeholder='{"name":"{{name}}","phone":"{{phone}}"}'
                                            className="w-full bg-[#1C1F26] border border-[#2D333B] rounded-lg p-2 text-xs text-white font-mono outline-none"
                                        />
                                    </div>
                                )}
                            </div>
                        ) : (
                            <p className="text-xs text-slate-500">Select a node on the canvas to configure it.</p>
                        )}

                        {/* Execute / Test Panel */}
                        <div className="pt-3 border-t border-[#2D333B] space-y-2.5">
                            <p className="text-[10px] font-black uppercase tracking-wider text-slate-400">Save &amp; Execute Test</p>
                            <input
                                type="text"
                                value={testName}
                                onChange={(e) => setTestName(e.target.value)}
                                placeholder="Recipient Name"
                                className="w-full bg-[#1C1F26] border border-[#2D333B] rounded-lg px-2.5 py-1.5 text-xs text-white outline-none"
                            />
                            <input
                                type="text"
                                value={testPhone}
                                onChange={(e) => setTestPhone(e.target.value)}
                                placeholder="+919876543210"
                                className="w-full bg-[#1C1F26] border border-[#2D333B] rounded-lg px-2.5 py-1.5 text-xs text-white font-mono outline-none"
                            />
                            <input
                                type="text"
                                value={testReply}
                                onChange={(e) => setTestReply(e.target.value)}
                                placeholder="Simulated Reply / Button (optional)"
                                className="w-full bg-[#1C1F26] border border-[#2D333B] rounded-lg px-2.5 py-1.5 text-xs text-white outline-none"
                            />
                            <button
                                type="button"
                                disabled={isExecuting || isSaving}
                                onClick={handleSaveAndExecuteTest}
                                className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-xs font-bold text-white disabled:opacity-50"
                            >
                                <Play className="w-3.5 h-3.5" />
                                <span>{isExecuting ? 'Executing...' : 'Save & Run Workflow'}</span>
                            </button>

                            {executionTrace && (
                                <div className="p-2.5 rounded-xl bg-[#16181D] border border-[#2D333B] space-y-1.5">
                                    <p className="text-[11px] font-bold flex items-center gap-1.5 text-emerald-400">
                                        {executionTrace.status === 'Failed' ? (
                                            <AlertCircle className="w-3.5 h-3.5 text-rose-400" />
                                        ) : (
                                            <CheckCircle2 className="w-3.5 h-3.5" />
                                        )}
                                        Status: {executionTrace.status}
                                    </p>
                                    {(executionTrace.stepResults || []).map((s, idx) => (
                                        <div key={idx} className="text-[10px] text-slate-300 border-t border-[#2D333B]/60 pt-1">
                                            <span className="font-bold text-white">{s.label}</span>: {s.detail}
                                        </div>
                                    ))}
                                </div>
                            )}
                        </div>
                    </div>
                </div>
            </div>
        </div>,
        document.body
    );
};

export default VisualWorkflowBuilderModal;
