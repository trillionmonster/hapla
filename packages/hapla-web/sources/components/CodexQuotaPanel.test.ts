import * as React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
// @ts-ignore existing renderer does not ship declarations
import { act, create } from 'react-test-renderer';
const mocks = vi.hoisted(() => ({ read: vi.fn(), reset: vi.fn(), confirm: vi.fn() }));
vi.mock('@/sync/codexQuota', () => ({ readCodexQuota: mocks.read, resetCodexQuota: mocks.reset }));
vi.mock('@/modal', () => ({ Modal: { confirm: mocks.confirm } }));
vi.mock('react-native', () => ({ ActivityIndicator: 'ActivityIndicator', Pressable: 'Pressable', Text: 'Text', View: 'View', AppState: { currentState: 'active', addEventListener: () => ({ remove() {} }) } }));
vi.mock('./ItemGroup', () => ({ ItemGroup: 'ItemGroup' }));
vi.mock('@/constants/Typography', () => ({ Typography: { default: () => ({}) } }));
vi.mock('react-native-unistyles', async () => { const { typeScale: typography } = await import('@/constants/typeScale'); return {
    useUnistyles: () => ({ theme: { typography, colors: {} } }), StyleSheet: { create: (factory: any) => factory({ typography, colors: {} }) },
}; });
import { CodexQuotaPanel } from './CodexQuotaPanel';
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
const snapshot = (overrides: object = {}) => ({ fetchedAt: Date.now(), accountKey: 'a'.repeat(64), email: 'quota@example.test', planType: 'pro', buckets: [{ id: 'codex', name: null, primary: { usedPercent: 7, windowDurationMins: 10080, resetsAt: Math.floor(Date.now() / 1000) + 3600 }, secondary: null, credits: null }], resetCredits: { availableCount: 4, credits: null }, ...overrides });

describe('Codex quota settings', () => {
    let tree: any;
    const render = async (props: object = {}) => act(async () => {
        const element = React.createElement(CodexQuotaPanel, { machineId: 'one', machineName: 'My executor', online: true, focused: true, ...props });
        if (tree) tree.update(element); else tree = create(element);
    });
    const text = () => {
        const flatten = (node: any): string => typeof node === 'string' ? node : Array.isArray(node) ? node.map(flatten).join('') : node ? flatten(node.children) : '';
        return flatten(tree.toJSON());
    };
    const button = (label: string) => tree.root.findAllByType('Pressable').find((node: any) => node.props.accessibilityLabel === label);
    const press = async (label: string) => { expect(button(label).props.disabled).not.toBe(true); await act(async () => button(label).props.onPress()); };
    beforeEach(() => {
        vi.useFakeTimers();
        mocks.read.mockReset().mockImplementation(async () => ({ success: true, snapshot: snapshot() }));
        mocks.reset.mockReset().mockImplementation(async () => ({ success: true, outcome: 'reset', snapshot: snapshot({ resetCredits: { availableCount: 3, credits: null } }) }));
        mocks.confirm.mockReset().mockResolvedValue(true);
    });
    afterEach(async () => { if (tree) await act(async () => tree.unmount()); tree = null; vi.useRealTimers(); });

    it('shows actual remaining quota, polls each minute and stops when settings lose focus', async () => {
        await render(); expect(text()).toContain('剩余 93%'); expect(text()).toContain('7天额度');
        await act(async () => vi.advanceTimersByTimeAsync(59_999)); expect(mocks.read).toHaveBeenCalledTimes(1);
        await act(async () => vi.advanceTimersByTimeAsync(1)); expect(mocks.read).toHaveBeenCalledTimes(2);
        await render({ focused: false }); await act(async () => vi.advanceTimersByTimeAsync(120_000));
        expect(mocks.read).toHaveBeenCalledTimes(2);
    });
    it('cancels without consuming and only sends a confirmed reset after approval', async () => {
        await render(); mocks.confirm.mockResolvedValueOnce(false);
        await press('重置 Codex 额度'); expect(mocks.reset).not.toHaveBeenCalled();
        await press('重置 Codex 额度'); expect(mocks.reset).toHaveBeenCalledTimes(1);
        expect(mocks.reset.mock.calls[0][1]).toMatchObject({ confirmed: true, expectedAccountKey: 'a'.repeat(64) });
        expect(text()).toContain('额度已重置'); expect(text()).toContain('3 次');
    });
    it('marks retained results as stale after failure and retries by refreshing immediately', async () => {
        await render(); mocks.read.mockRejectedValueOnce(new Error('socket disconnected'));
        await press('刷新 Codex 额度'); expect(text()).toContain('数据已过期'); expect(text()).toContain('剩余 93%');
        expect(button('重置 Codex 额度').props.disabled).toBe(true);
        await press('刷新 Codex 额度'); expect(mocks.read).toHaveBeenLastCalledWith('one', true); expect(text()).not.toContain('数据已过期');
    });
    it('opens only one confirmation and submits once on repeated clicks', async () => {
        let approve!: (value: boolean) => void;
        mocks.confirm.mockImplementationOnce(() => new Promise(resolve => { approve = resolve; }));
        await render();
        await act(async () => { const onPress = button('重置 Codex 额度').props.onPress; onPress(); onPress(); });
        expect(mocks.confirm).toHaveBeenCalledTimes(1);
        expect(mocks.reset).not.toHaveBeenCalled();
        await act(async () => approve(true));
        expect(mocks.reset).toHaveBeenCalledTimes(1);
    });
    it('retries an unacknowledged reset with the same idempotency key after refresh', async () => {
        await render(); mocks.reset.mockRejectedValueOnce(new Error('timeout'));
        await press('重置 Codex 额度'); const request = mocks.reset.mock.calls[0][1];
        await press('刷新 Codex 额度'); await press('重置 Codex 额度');
        expect(mocks.reset.mock.calls[1][1]).toEqual(request);
        expect(mocks.confirm.mock.calls[1][1]).toContain('同一次操作编号');
    });
    it('never enables a reset when credits are unknown or zero', async () => {
        mocks.read.mockResolvedValueOnce({ success: true, snapshot: snapshot({ resetCredits: null }) });
        await render(); expect(button('重置 Codex 额度').props.disabled).toBe(true); expect(text()).toContain('暂未提供');
        mocks.read.mockResolvedValueOnce({ success: true, snapshot: snapshot({ resetCredits: { availableCount: 0, credits: null } }) });
        await press('刷新 Codex 额度'); expect(button('重置 Codex 额度').props.disabled).toBe(true);
    });
});
