#!/usr/bin/env node
// Deterministic ACP boundary for dev-hapla. Never contacts a model provider.
const fs = require('node:fs');
const path = require('node:path');
const readline = require('node:readline');
const { randomUUID } = require('node:crypto');
if (process.argv.includes('--version')) { console.log('antigravity-fixture 1'); process.exit(0); }
if (process.argv.includes('--help')) { console.log('agy acp fixture'); process.exit(0); }
const file = process.env.HAPLA_ACP_FIXTURE_STATE;
const read = () => file && fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : { sessions: {}, observations: [] };
const save = state => { if (!file) return; const temp = file + '.tmp-' + process.pid; fs.writeFileSync(temp, JSON.stringify(state)); fs.renameSync(temp, file); };
const record = value => { if (!file) return; const state = read(); state.observations.push(value); save(state); };
const write = value => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...value }) + '\n');
const reply = (id, result) => write({ id, result });
let sessionId = 'native-acp-fixture';
let configOptions = [
    { id: 'model', name: 'Model', category: 'model', type: 'select', currentValue: 'model-a', options: [{ value: 'model-a', name: 'Model A' }, { value: 'model-b', name: 'Model B' }] },
    { id: 'thinking', name: 'Thinking level', category: 'thought_level', type: 'select', currentValue: 'low', options: [{ value: 'low', name: 'Low' }, { value: 'high', name: 'High' }] },
    { id: 'fast', name: 'Fast mode', category: 'speed', type: 'boolean', currentValue: false },
];
const modes = { currentModeId: 'ask', availableModes: [{ id: 'ask', name: 'Ask' }, { id: 'plan', name: 'Plan' }] };
const update = update => write({ method: 'session/update', params: { sessionId, update } });
const interactions = new Map();
const held = new Set();
const finish = (id, text) => {
    update({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'ACP fixture: ' } });
    update({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text } });
    update({ sessionUpdate: 'usage_update', used: 1200, size: 32000, cost: { amount: 0.02, currency: 'credits' } });
    reply(id, { stopReason: 'end_turn' });
};
const rl = readline.createInterface({ input: process.stdin });
rl.on('line', line => {
    const message = JSON.parse(line);
    if (!message.method) {
        const interaction = interactions.get(message.id); if (!interaction) return;
        interactions.delete(message.id);
        record({ type: interaction.kind, result: message.result });
        if (interaction.kind === 'permission') {
            const allowed = message.result?.outcome?.optionId === 'opaque-allow';
            if (allowed) fs.writeFileSync(path.join(process.cwd(), 'acp-result.txt'), 'approved ACP edit\n');
            update({ sessionUpdate: 'tool_call_update', toolCallId: 'edit-call', status: allowed ? 'completed' : 'failed', content: [{ type: 'diff', path: path.join(process.cwd(), 'acp-result.txt'), oldText: null, newText: allowed ? 'approved ACP edit\n' : '' }] });
            finish(interaction.promptId, allowed ? 'permission approved' : 'permission declined');
        } else finish(interaction.promptId, `form ${message.result?.action}`);
        return;
    }
    const { method, params, id } = message;
    record({ type: 'method', method, sessionId: params?.sessionId });
    switch (method) {
        case 'initialize': reply(id, { protocolVersion: Number(process.env.HAPLA_ACP_FIXTURE_VERSION ?? 1), agentInfo: { name: 'Antigravity fixture', version: '1' }, agentCapabilities: { loadSession: true, promptCapabilities: { image: true }, sessionCapabilities: { ...(process.env.HAPLA_ACP_FIXTURE_LOAD_ONLY ? {} : { resume: {} }), ...(process.env.HAPLA_ACP_FIXTURE_NO_FORK ? {} : { fork: {} }), list: {}, close: {} } } }); break;
        case 'session/fork': {
            const state = read();
            if (state.failFork) { state.failFork = false; save(state); write({ id, error: { code: -32603, message: 'fixture fork failed once' } }); break; }
            const child = 'native-fork-' + randomUUID();
            state.sessions[child] = structuredClone(state.sessions[params.sessionId] ?? { configOptions, mode: modes.currentModeId }); save(state);
            reply(id, { sessionId: child, configOptions, modes }); break;
        }
        case 'session/new':
        case 'session/resume':
        case 'session/load': {
            if (read().authRequired) { write({ id, error: { code: -32000, message: 'Authentication required' } }); break; }
            if (params.sessionId) sessionId = params.sessionId;
            const saved = read().sessions[sessionId];
            if (saved) { configOptions = saved.configOptions; modes.currentModeId = saved.mode; }
            if (method === 'session/load') update({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'ACP_REPLAY_SENTINEL' } });
            reply(id, { ...(method === 'session/new' ? { sessionId } : {}), configOptions, modes });
            update({ sessionUpdate: 'available_commands_update', availableCommands: [{ name: 'plan', description: 'Plan a task' }, { name: 'compact', description: 'Compact context' }] });
            break;
        }
        case 'session/set_config_option': {
            if (read().failConfig) { const state = read(); state.failConfig = false; save(state); write({ id, error: { code: -32602, message: 'fixture rejected configuration once' } }); break; }
            const option = configOptions.find(row => row.id === params.configId); option.currentValue = params.value;
            record({ type: 'config', id: params.configId, value: params.value, valueType: params.type });
            const state = read(); state.sessions[sessionId] = { ...state.sessions[sessionId], configOptions, mode: modes.currentModeId }; if (file) save(state);
            reply(id, { configOptions }); break;
        }
        case 'session/set_mode': modes.currentModeId = params.modeId; reply(id, {}); break;
        case 'session/list': reply(id, { sessions: [{ sessionId, cwd: process.cwd(), title: 'ACP fixture' }] }); break;
        case 'session/close':
            if (params.sessionId === sessionId) { for (const promptId of held) reply(promptId, { stopReason: 'cancelled' }); held.clear(); }
            reply(id, {}); break;
        case 'session/cancel': {
            record({ type: 'cancel', sessionId });
            const cancelled = [...held]; held.clear();
            setTimeout(() => { for (const promptId of cancelled) reply(promptId, { stopReason: 'cancelled' }); record({ type: 'cancel-complete', sessionId }); }, read().cancelDelayMs ?? 0); break;
        }
        case 'session/prompt': {
            const nativeText = params.prompt.filter(row => row.type === 'text').map(row => row.text).join('\n');
            const text = /<side_question>\n([\s\S]+)\n<\/side_question>/.exec(nativeText)?.[1] ?? nativeText;
            record({ type: 'prompt', sessionId, text, nativeText, hasImage: params.prompt.some(row => row.type === 'image' && row.data && row.mimeType), imageCount: params.prompt.filter(row => row.type === 'image' && row.data && row.mimeType).length, config: configOptions.map(row => [row.id, row.currentValue]) });
            update({ sessionUpdate: 'session_info_update', title: 'Antigravity acceptance' });
            update({ sessionUpdate: 'plan_update', plan: { type: 'items', planId: 'plan', entries: [{ content: 'Verify ACP', priority: 'high', status: 'in_progress' }] } });
            if (text.startsWith('ACP_REMEMBER ')) {
                const state = read(); state.sessions[sessionId] = { ...(state.sessions[sessionId] ?? { configOptions, mode: modes.currentModeId }), memory: text.slice(13) }; save(state); finish(id, 'remembered');
            } else if (text === 'ACP_READ_MEMORY') finish(id, read().sessions[sessionId]?.memory ?? 'no memory');
            else if (text.includes('ACP_PERMISSION')) {
                update({ sessionUpdate: 'tool_call', toolCallId: 'edit-call', title: 'Edit acp-result.txt', kind: 'edit', status: 'pending' });
                interactions.set('native-permission', { kind: 'permission', promptId: id });
                write({ id: 'native-permission', method: 'session/request_permission', params: { sessionId, toolCall: { toolCallId: 'edit-call', title: 'Edit acp-result.txt' }, options: [{ optionId: 'opaque-allow', name: 'Allow this edit', kind: 'allow_once' }, { optionId: 'opaque-deny', name: 'Deny this edit', kind: 'reject_once' }] } });
            } else if (text.includes('ACP_FORM')) {
                interactions.set('native-form', { kind: 'form', promptId: id });
                write({ id: 'native-form', method: 'elicitation/create', params: { sessionId, mode: 'form', message: 'Choose the approach', requestedSchema: { type: 'object', properties: { approach: { type: 'string', enum: ['careful', 'fast'], title: 'Approach' }, count: { type: 'integer', minimum: 1, maximum: 5, title: 'Count' } }, required: ['approach', 'count'] } } });
            } else if (text.includes('ACP_HOLD')) held.add(id);
            else {
                for (const promptId of held) finish(promptId, 'steered original task'); held.clear();
                finish(id, text);
            }
            break;
        }
        case 'test/echo': reply(id, params); break;
        case 'test/crash': process.exit(9); break;
        case 'test/hold': break;
        default: if (id !== undefined) write({ id, error: { code: -32601, message: 'Method not found' } });
    }
});
