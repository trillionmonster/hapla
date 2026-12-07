import * as React from 'react';
// @ts-expect-error installed renderer lacks declarations
import { act, create } from 'react-test-renderer';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Metadata } from '@/sync/storageTypes';
import { defaultCodexPreferences } from '@/sync/codexPreferences';
import { agentSettingsFields, resolveSettingsProvider, type AgentSettingsProps } from './agentSettingsModel';
const mock = vi.hoisted(() => ({ rpc: vi.fn(), sessions: {} as Record<string, any> }));
vi.mock('@/sync/apiSocket', () => ({ apiSocket: { sessionCommand: mock.rpc } }));
vi.mock('@/sync/storage', () => ({ storage: (selector: any) => selector({ sessions: mock.sessions }) }));
vi.mock('./WorkspaceControl.web', () => ({ useWorkspaceControlStyle: () => ({}) }));
import { AgentSettings } from './AgentSettings.web';
const metadata = () => ({ path: '/workspace', host: 'dev-hapla', flavor: 'antigravity', acp: {
    sessionId: 'opaque-native-session', protocolVersion: 1, busy: false, commands: [], capabilities: {},
    configOptions: [
        { id: 'opaque/model', category: 'model', name: 'Model', type: 'select', currentValue: 'model/a', options: [{ group: 'gemini', name: 'Gemini', options: [{ value: 'model/a', name: 'Gemini A' }, { value: 'model/b', name: 'Gemini B' }] }] },
        { id: 'opaque/effort', category: 'thought_level', name: 'Thinking', type: 'select', currentValue: 'high', options: [{ value: 'high', name: 'High' }, { value: 'low', name: 'Low' }] },
    ], modes: { currentModeId: 'default', availableModes: [{ id: 'default', name: '执行' }, { id: 'plan', name: '规划' }] },
} } as Metadata);
let view: any;
beforeEach(() => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; vi.clearAllMocks(); mock.sessions = {}; mock.rpc.mockResolvedValue({ success: true }); });
afterEach(async () => { if (view) await act(async () => view.unmount()); view = undefined; });
const select = (label: string) => view.root.findAllByType('select').find((item: any) => item.props['aria-label'] === label);
const render = async (props: AgentSettingsProps) => act(async () => { view = create(React.createElement(AgentSettings, props)); });
it('uses the conversation provider instead of a stale agent selection', () => {
    expect(resolveSettingsProvider('antigravity', 'codex')).toBe('antigravity');
    expect(resolveSettingsProvider('claude', 'codex')).toBe('claude');
    expect(resolveSettingsProvider(undefined, 'codex')).toBe('codex');
});
it('uses the resumed native runtime for settings opened from the original conversation link', async () => {
    const old = metadata(); old.acp!.closed = true;
    const current = metadata(); current.acp!.permissionMode = 'yolo';
    current.conversationRootSessionId = 'old';
    mock.sessions = { old: { id: 'old', conversationId: 'conversation', active: false, createdAt: 1, metadata: old },
        resumed: { id: 'resumed', conversationId: 'conversation', active: true, createdAt: 2, metadata: current },
        other: { id: 'other', conversationId: 'conversation', active: true, createdAt: 3, metadata: { ...current, acp: { ...current.acp, sessionId: 'different-native' } } } };
    await render({ provider: 'antigravity', sessionId: 'old', metadata: old });
    expect(select('执行权限').props.value).toBe('yolo');
    await act(async () => select('执行权限').props.onChange({ target: { value: 'default' } }));
    expect(mock.rpc).toHaveBeenCalledWith('resumed', 'acp-permission-mode', { mode: 'default' });
});
it('sends opaque ACP config and mode IDs while ignoring generic model and permission defaults', async () => {
    const props: AgentSettingsProps = { provider: 'antigravity', sessionId: 'hapla-session', metadata: metadata(),
        permissions: [{ key: 'default', name: 'Antigravity permissions' }], models: [{ key: 'default', name: 'CLI default' }] };
    await render(props);
    expect(view.root.findAllByType('select')).toHaveLength(3);
    expect(select('执行权限')).toBeUndefined();
    expect(select('模型').props.value).toBe('model/a');
    await act(async () => select('模型').props.onChange({ target: { value: 'model/b' } }));
    expect(mock.rpc).toHaveBeenLastCalledWith('hapla-session', 'acp-config', { id: 'opaque/model', value: 'model/b' });
    await act(async () => select('工作模式').props.onChange({ target: { value: 'plan' } }));
    expect(mock.rpc).toHaveBeenLastCalledWith('hapla-session', 'acp-mode', { modeId: 'plan' });
});
it('retains the confirmed native value after failure and supports retry', async () => {
    await render({ provider: 'antigravity', sessionId: 'session', metadata: metadata() });
    mock.rpc.mockRejectedValueOnce(new Error('native rejected configuration'));
    await act(async () => select('模型').props.onChange({ target: { value: 'model/b' } }));
    expect(select('模型').props.value).toBe('model/a');
    expect(view.root.findByProps({ role: 'alert' }).children).toContain('native rejected configuration');
    await act(async () => select('模型').props.onChange({ target: { value: 'model/b' } }));
    expect(mock.rpc).toHaveBeenCalledTimes(2);
    expect(view.root.findAllByProps({ role: 'alert' })).toHaveLength(0);
});
it('switches all fields together between Codex, ACP, and Claude', async () => {
    const onPreferencesChange = vi.fn();
    const common = { sessionId: 'one', models: [{ key: 'default', name: 'Default' }], permissions: [{ key: 'default', name: 'Default' }],
        onModelChange: vi.fn(), onPermissionChange: vi.fn(), preferences: defaultCodexPreferences, onPreferencesChange };
    await render({ ...common, provider: 'codex' });
    expect(select('工作模式')).toBeDefined();
    await act(async () => view.update(React.createElement(AgentSettings, { ...common, sessionId: 'two', provider: 'antigravity', metadata: metadata() })));
    expect(select('回复长度')).toBeUndefined(); expect(select('执行权限')).toBeUndefined(); expect(select('工作模式')).toBeDefined();
    await act(async () => view.update(React.createElement(AgentSettings, { ...common, sessionId: 'three', provider: 'claude' })));
    expect(select('工作模式')).toBeUndefined(); expect(select('回复长度')).toBeUndefined(); expect(select('执行权限')).toBeDefined();
    expect(onPreferencesChange).not.toHaveBeenCalled();
});
it('keeps delivery controls out of settings while running and disables native config', () => {
    const meta = metadata(); meta.acp!.busy = true;
    const fields = agentSettingsFields({ provider: 'antigravity', sessionId: 'session', metadata: meta }, mock.rpc);
    expect(fields.find(field => field.label === '模型')?.disabled).toBe(true);
    expect(fields.find(field => field.label === '运行中发送')).toBeUndefined();
});
it('confirms ACP YOLO through the worker before updating shared permission preferences', async () => {
    const meta = metadata(); meta.acp!.permissionMode = 'default'; meta.acp!.busy = true;
    const onPermissionChange = vi.fn();
    const field = agentSettingsFields({ provider: 'antigravity', sessionId: 'session', metadata: meta,
        permissions: [{ key: 'default', name: 'Default' }, { key: 'yolo', name: 'YOLO' }], onPermissionChange }, mock.rpc).find(field => field.id === 'permission')!;
    expect(field.disabled).not.toBe(true);
    mock.rpc.mockRejectedValueOnce(new Error('connection lost'));
    await expect(field.change('yolo')).rejects.toThrow('connection lost');
    expect(onPermissionChange).not.toHaveBeenCalled();
    mock.rpc.mockResolvedValueOnce({ success: true });
    await field.change('yolo');
    expect(mock.rpc).toHaveBeenLastCalledWith('acp-permission-mode', { mode: 'yolo' });
    expect(onPermissionChange).toHaveBeenCalledWith(expect.objectContaining({ key: 'yolo' }));
});
it('never invents ACP choices before a native session has been created', async () => {
    await render({ provider: 'antigravity' });
    expect(view.root.findAllByType('select')).toHaveLength(0);
    expect(view.root.findByProps({ role: 'status' }).children.join('')).toContain('选择执行器和目录');
});

it('edits native settings inline before a Hapla conversation exists without calling session RPC', async () => {
    const changed = vi.fn();
    const source = metadata().acp!;
    await render({ provider: 'antigravity', embedded: true, acpConfiguration: source, onAcpConfigurationChange: changed });
    expect(view.root.findAllByType('header')).toHaveLength(0);
    expect(select('模型').props.value).toBe('model/a');
    expect(select('运行中发送')).toBeUndefined();
    await act(async () => select('模型').props.onChange({ target: { value: 'model/b' } }));
    expect(changed).toHaveBeenCalledWith(expect.objectContaining({ configOptions: expect.arrayContaining([expect.objectContaining({ id: 'opaque/model', currentValue: 'model/b' })]) }));
    expect(mock.rpc).not.toHaveBeenCalled();
});

it('keeps the model, thinking, and mode fields in the same order for Codex and native ACP', () => {
    const meta = metadata(); meta.acp!.configOptions.unshift({ id: 'extra', name: 'Extra', type: 'boolean', currentValue: false });
    const native = agentSettingsFields({ provider: 'antigravity', metadata: meta, sessionId: 'session' }, mock.rpc);
    const codex = agentSettingsFields({ provider: 'codex', models: [{ key: 'default', name: 'Default' }], onModelChange: vi.fn(),
        efforts: [{ key: 'default', name: 'Default' }, { key: 'high', name: 'High' }], onEffortChange: vi.fn(),
        preferences: defaultCodexPreferences, onPreferencesChange: vi.fn() }, mock.rpc);
    expect(native.slice(0, 3).map(field => field.label)).toEqual(['模型', '思考深度', '工作模式']);
    expect(codex.slice(0, 3).map(field => field.label)).toEqual(native.slice(0, 3).map(field => field.label));
});
