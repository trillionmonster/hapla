import React from 'react';
// @ts-expect-error renderer declarations are not installed
import { act, create } from 'react-test-renderer';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
const mock = vi.hoisted(() => ({ sessions: {} as Record<string, any>, kill: vi.fn(), replace: vi.fn(), alert: vi.fn() }));
vi.mock('@/sync/ops', () => ({ sessionKill: mock.kill }));
vi.mock('@/sync/storage', () => ({ storage: (selector: any) => selector({ sessions: mock.sessions }), useLocalSetting: () => false, useSession: () => null }));
vi.mock('@/modal', () => ({ Modal: { alert: mock.alert } }));
vi.mock('expo-router', () => ({ useRouter: () => ({ replace: mock.replace, push: vi.fn() }) }));
vi.mock('@/text', () => ({ t: (key: string) => key }));
vi.mock('./useDeleteConversationAction', () => ({ useDeleteConversationAction: () => ({ deleting: false, requestDelete: vi.fn() }) }));
vi.mock('@/utils/copySessionMetadataToClipboard', () => ({ copySessionMetadataToClipboard: vi.fn(), copySessionMetadataAndLogsToClipboard: vi.fn() }));
import { useSessionQuickActions } from './useSessionQuickActions';
import { latestAcpRuntime } from '@/components/agentSettingsProvider';
let view: any, actions: ReturnType<typeof useSessionQuickActions>['actionItems'];
const session = (id = 'native') => ({ id, active: true, createdAt: 1, conversationId: 'conversation', metadata: { flavor: 'antigravity', acp: { sessionId: 'opaque-acp', configOptions: [], capabilities: { sessionCapabilities: { resume: {} } }, queuedCount: 0 } } } as any);
async function render(source: any) {
    function Harness() { actions = useSessionQuickActions(source).actionItems; return null; }
    await act(async () => { view = create(React.createElement(Harness)); });
}
beforeEach(() => { (globalThis as any).__DEV__ = false; (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; vi.clearAllMocks(); mock.sessions = {}; mock.kill.mockResolvedValue({ success: true }); });
afterEach(async () => { if (view) await act(async () => view.unmount()); view = null; });
it('offers sleep for a resumable online Antigravity session and uses the existing lifecycle RPC', async () => {
    await render(session());
    await act(async () => actions.find(action => action.id === 'sleep')!.onPress());
    expect(mock.kill).toHaveBeenCalledWith('native'); expect(mock.replace).toHaveBeenCalledWith('/');
});
it('sleeps the active replacement when the menu is opened on the original link', async () => {
    const old = session('old'); old.active = false; old.metadata.acp.closed = true;
    const current = session('current'); current.createdAt = 2; mock.sessions = { old, current };
    await render(old); await act(async () => actions.find(action => action.id === 'sleep')!.onPress());
    expect(mock.kill).toHaveBeenCalledWith('current');
});
it('does not advertise sleep for a native agent that cannot resume its session', async () => {
    const source = session(); source.metadata.acp.capabilities = {};
    await render(source); expect(actions.some(action => action.id === 'sleep')).toBe(false);
});
it('hides sleep after the native process closes even before presence expires', async () => {
    const source = session(); source.metadata.acp.closed = true;
    await render(source); expect(actions.some(action => action.id === 'sleep')).toBe(false);
});
it('keeps queued input and reports failure without navigating away', async () => {
    const source = session(); source.metadata.acp.queuedCount = 1; await render(source);
    await act(async () => actions.find(action => action.id === 'sleep')!.onPress());
    expect(mock.kill).not.toHaveBeenCalled(); expect(mock.replace).not.toHaveBeenCalled(); expect(mock.alert).toHaveBeenCalled();
});
it('retains the session and allows retry when sleep fails', async () => {
    mock.kill.mockResolvedValueOnce({ success: false, message: 'temporarily unavailable' }); await render(session());
    await act(async () => actions.find(action => action.id === 'sleep')!.onPress());
    expect(mock.replace).not.toHaveBeenCalled(); expect(mock.alert).toHaveBeenCalledWith('休眠失败', 'temporarily unavailable');
    await act(async () => actions.find(action => action.id === 'sleep')!.onPress());
    expect(mock.replace).toHaveBeenCalledWith('/');
});
it('chooses the latest sleeping native snapshot for automatic recovery from an old link', () => {
    const old = session('old'); old.active = false; old.metadata.acp.permissionMode = 'default';
    const latest = session('latest'); latest.active = false; latest.createdAt = 2; latest.metadata.acp.closed = true; latest.metadata.acp.permissionMode = 'yolo'; latest.metadata.conversationRootSessionId = old.id;
    expect(latestAcpRuntime(old, { old, latest })).toBe(latest);
    expect(latestAcpRuntime(old, { old, latest }, true)).toBeUndefined();
});
