import * as React from 'react';
// @ts-expect-error installed renderer lacks declarations
import { act, create } from 'react-test-renderer';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { AcpConfiguration } from '@hapla/wire';
const mock = vi.hoisted(() => ({ rpc: vi.fn(), machine: vi.fn(), sessions: {} as any }));
vi.mock('@/sync/apiSocket', () => ({ apiSocket: { sessionCommand: mock.rpc, machineRPC: mock.machine } }));
vi.mock('@/sync/storage', () => ({ storage: { getState: () => ({ sessions: mock.sessions }) } }));
import { applyInitialAcpConfiguration, useNewSessionAcpSettings } from './useNewSessionAcpSettings';
const configuration: AcpConfiguration = { configOptions: [{ id: 'opaque/model', category: 'model', name: 'Model', type: 'select', currentValue: 'a', options: [{ value: 'a', name: 'Model A' }, { value: 'b', name: 'Model B' }] }] };
let view: any; let result: ReturnType<typeof useNewSessionAcpSettings>;
function Harness(props: Parameters<typeof useNewSessionAcpSettings>[0]) { result = useNewSessionAcpSettings(props); return null; }
beforeEach(() => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; vi.clearAllMocks(); mock.sessions = {}; mock.rpc.mockResolvedValue({ success: true }); });
afterEach(async () => { if (view) await act(async () => view.unmount()); view = undefined; });
it('applies initial opaque settings before proceeding and stops on the first rejected configuration', async () => {
    mock.rpc.mockRejectedValueOnce(new Error('native rejected'));
    await expect(applyInitialAcpConfiguration('new-session', configuration)).rejects.toThrow('native rejected');
    expect(mock.rpc).toHaveBeenCalledWith('new-session', 'acp-config', { id: 'opaque/model', value: 'a' });
    await expect(applyInitialAcpConfiguration('new-session', configuration)).resolves.toBeUndefined();
    expect(mock.rpc).toHaveBeenCalledTimes(2);
});
it('applies YOLO before the first message and preserves failures for a retry', async () => {
    await expect(applyInitialAcpConfiguration('new-session', { ...configuration, permissionMode: 'default' }, 'yolo')).resolves.toBeUndefined();
    expect(mock.rpc).toHaveBeenLastCalledWith('new-session', 'acp-permission-mode', { mode: 'yolo' });
    mock.rpc.mockRejectedValueOnce(new Error('offline'));
    await expect(applyInitialAcpConfiguration('new-session', { configOptions: [], permissionMode: 'default' }, 'yolo')).rejects.toThrow('offline');
});
it('refuses unsupported YOLO on an old worker before sending anything', async () => {
    await expect(applyInitialAcpConfiguration('old-session', configuration, 'yolo')).rejects.toThrow('更新执行器');
    expect(mock.rpc).not.toHaveBeenCalled();
});
it('ignores a stale response after changing machines and preserves saved scoped choices', async () => {
    let resolveOld!: (value: AcpConfiguration) => void;
    mock.machine.mockImplementationOnce(() => new Promise(resolve => { resolveOld = resolve; })).mockResolvedValueOnce(configuration);
    const props = { enabled: true, machineId: 'old', directory: '/workspace', online: true, onDraft: vi.fn() };
    await act(async () => { view = create(React.createElement(Harness, props)); });
    await act(async () => view.update(React.createElement(Harness, { ...props, machineId: 'next', draft: { scope: JSON.stringify(['next', '/workspace']), values: { 'opaque/model': 'b' } } })));
    expect(result!.configuration?.configOptions[0].currentValue).toBe('b');
    await act(async () => resolveOld({ configOptions: [] }));
    expect(result!.configuration?.configOptions[0].currentValue).toBe('b');
});
it('shows failed discovery in place and supports retry', async () => {
    mock.machine.mockRejectedValueOnce(new Error('login required')).mockResolvedValueOnce(configuration);
    await act(async () => { view = create(React.createElement(Harness, { enabled: true, machineId: 'machine', directory: '/workspace', online: true, onDraft: vi.fn() })); });
    expect(result!.error).toBe('login required');
    await act(async () => result!.retry());
    expect(result!.error).toBe(''); expect(result!.configuration?.configOptions).toHaveLength(1);
});
