import * as React from 'react';
// @ts-expect-error installed renderer lacks declarations
import { act, create } from 'react-test-renderer';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
const fixture = vi.hoisted(() => ({ session: {} as any, rpc: vi.fn() }));
vi.mock('@/sync/storage', () => ({ useSession: () => fixture.session }));
vi.mock('@/sync/apiSocket', () => ({ apiSocket: { sessionCommand: fixture.rpc } }));
vi.mock('@expo/vector-icons/Ionicons', () => ({ default: 'Icon' }));
vi.mock('./layout', () => ({ layout: { maxWidth: 800 } }));
vi.mock('./codexFollowupStyle', () => ({ useCodexFollowupStyle: () => ({}) }));
vi.mock('./ComposerPopup.web', () => ({ ComposerPopup: 'div' }));
import { CodexFollowupControls } from './CodexFollowupControls.web';

let root: any;
beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    vi.clearAllMocks();
    vi.stubGlobal('document', new EventTarget());
    vi.stubGlobal('requestAnimationFrame', (callback: () => void) => { callback(); return 0; });
    fixture.session = { agentState: { codexInputs: { paused: true, items: [{ id: 'input-1', message: 'Original queued question', revision: 4, createdAt: 1 }] } } };
    fixture.rpc.mockResolvedValue({});
});
afterEach(async () => { if (root) await act(async () => root.unmount()); root = undefined; vi.unstubAllGlobals(); });
async function mount(onMode = vi.fn()) { await act(async () => { root = create(React.createElement(CodexFollowupControls, { sessionId: 'session', mode: 'steer', onMode, onSideChat: vi.fn() })); }); }
const labelled = (label: string) => root.root.findAllByType('button').find((button: any) => button.props['aria-label'] === label);
const click = async (label: string) => { await act(async () => labelled(label).props.onClick()); };

describe('Web follow-up controls', () => {
    it('exposes native ACP side questions and replacement through the shared menu and uses the ACP queue RPC', async () => {
        fixture.session = { metadata: { flavor: 'antigravity', acp: { inputCapabilities: { replace: true, sideChats: true, queue: true } } }, agentState: { acpInputs: { paused: false, items: [] } } };
        const onMode = vi.fn(); await mount(onMode); await click('选择发送方式');
        expect(root.root.findAll((node: any) => node.props.role === 'menuitemradio').map((node: any) => node.props['aria-label'])).toEqual(['补充当前任务', '排队下一轮', '旁问 BTW', '停止并发送']);
        await click('停止并发送'); expect(onMode).toHaveBeenCalledWith('replace');
        expect(labelled('打开旁问侧栏')).toBeDefined();
        await click('查看待发送队列');
        const pause = root.root.findAllByType('button').find((node: any) => node.children.includes('暂停队列'));
        await act(async () => pause.props.onClick());
        expect(fixture.rpc).toHaveBeenCalledWith('session', 'acp-queue', { action: 'pause' });
    });
    it('uses the same delivery menu for ACP while exposing only supported modes and queue state', async () => {
        fixture.session = { metadata: { flavor: 'antigravity', acp: { queuedCount: 2 } } };
        const onMode = vi.fn(); await mount(onMode);
        expect(labelled('打开旁问侧栏')).toBeUndefined(); expect(labelled('更多会话操作')).toBeUndefined();
        await click('选择发送方式');
        expect(root.root.findAll((node: any) => node.props.role === 'menuitemradio').map((node: any) => node.props['aria-label'])).toEqual(['补充当前任务', '排队下一轮']);
        await click('排队下一轮'); expect(onMode).toHaveBeenCalledWith('queue');
        await click('查看待发送队列');
        expect(root.root.findAllByType('div').some((node: any) => node.props.className === 'hapla-followup-empty' && node.children.join('').includes('2 条消息等待处理'))).toBe(true);
        expect(fixture.rpc).not.toHaveBeenCalled();
    });
    it('retains the selected delivery and draft after an ACP mode failure and permits retry', async () => {
        fixture.session = { metadata: { flavor: 'antigravity', acp: {} } };
        const onMode = vi.fn().mockRejectedValueOnce(new Error('Worker unavailable')).mockResolvedValueOnce(undefined);
        await mount(onMode); await click('选择发送方式'); await click('排队下一轮');
        expect(root.root.findAll((node: any) => node.props.role === 'menu')).toHaveLength(1);
        expect(labelled('补充当前任务').props['aria-checked']).toBe(true);
        expect(root.root.findAll((node: any) => node.props.role === 'alert')[0].children).toContain('Worker unavailable');
        await click('排队下一轮'); expect(onMode).toHaveBeenCalledTimes(2);
        expect(root.root.findAll((node: any) => node.props.role === 'menu')).toHaveLength(0);
    });
    it('can pause an empty queue before the next message arrives', async () => {
        fixture.session.agentState.codexInputs = { paused: false, items: [] };
        await mount(); await click('查看待发送队列');
        const pause = root.root.findAllByType('button').find((button: any) => button.children.includes('暂停队列'));
        expect(pause.props.disabled).not.toBe(true);
        await act(async () => pause.props.onClick());
        expect(fixture.rpc).toHaveBeenCalledWith('session', 'codex-queue', { action: 'pause' });
    });
    it('uses one selected ordinary input when an older worker cannot exclude unknown delivery from queue resume', async () => {
        fixture.session.agentState.codexInputs.items.push({ id: 'legacy', message: 'Possibly delivered earlier', revision: 0, createdAt: 0,
            error: '运行环境已重启，请确认后重试这条消息' });
        await mount(); await click('查看待发送队列');
        const next = root.root.findAllByType('button').find((button: any) => button.children.includes('发送下一条'));
        expect(next).toBeDefined(); await act(async () => next.props.onClick());
        expect(fixture.rpc).toHaveBeenCalledWith('session', 'codex-queue', { action: 'start', id: 'input-1' });
        expect(fixture.rpc).not.toHaveBeenCalledWith('session', 'codex-queue', { action: 'start' });
    });
    it('separates restored unknown-delivery messages from the ordinary queue and requires an explicit resend', async () => {
        fixture.session.agentState.codexInputs.items = [{ id: 'recovered', message: 'Older instruction', revision: 0, createdAt: 1,
            error: '运行环境已重启，请确认后重试这条消息' }];
        await mount();
        expect(labelled('查看待发送队列').findAllByType('span').some((span: any) => span.props.className === 'hapla-followup-recovery-count')).toBe(true);
        await click('查看待发送队列');
        expect(root.root.findByType('details').props.open).not.toBe(true);
        expect(root.root.findAllByType('button').find((button: any) => button.children.includes('继续队列')).props.disabled).toBe(true);
        await click('确认重新发送');
        expect(fixture.rpc).toHaveBeenCalledWith('session', 'codex-queue', { action: 'inject', id: 'recovered', revision: 0 });
    });
    it('retains the review target after an RPC failure and retries with the same operation id', async () => {
        fixture.session.agentState.codexRuntime = { epoch: 'epoch', threadId: 'native-thread' };
        await mount(); await click('更多会话操作'); await click('代码审查');
        await act(async () => root.root.findByType('select').props.onChange({ target: { value: 'baseBranch' } }));
        await act(async () => root.root.findByType('textarea').props.onChange({ target: { value: 'release/main' } }));
        const submit = () => root.root.findAllByType('button').find((button: any) => button.children.includes('开始审查'));
        fixture.rpc.mockRejectedValueOnce(new Error('Executor disconnected'));
        await act(async () => submit().props.onClick());
        expect(root.root.findByType('textarea').props.value).toBe('release/main');
        expect(root.root.findAll((node: any) => node.props.role === 'alert')[0].children).toContain('Executor disconnected');
        const first = fixture.rpc.mock.calls[0];
        expect(first.slice(0, 2)).toEqual(['session', 'codex-thread-operation']);
        expect(first[2]).toMatchObject({ epoch: 'epoch', threadId: 'native-thread', action: { operation: 'review', target: { type: 'baseBranch', branch: 'release/main' } } });
        await act(async () => submit().props.onClick());
        expect(fixture.rpc.mock.calls[1][2].id).toBe(first[2].id);
        expect(root.root.findAllByType('textarea')).toHaveLength(0);
    });
    it('changes delivery mode without canceling or submitting a task', async () => {
        const onMode = vi.fn(); await mount(onMode);
        await click('选择发送方式');
        await click('旁问 BTW');
        expect(onMode).toHaveBeenCalledWith('btw');
        expect(fixture.rpc).not.toHaveBeenCalled();
        expect(root.root.findAll((node: any) => node.props.role === 'menu')).toHaveLength(0);
    });
    it('retains an edited question and shows the error when its queue revision is stale', async () => {
        await mount(); await click('查看待发送队列'); await click('修改');
        await act(async () => root.root.findByType('textarea').props.onChange({ target: { value: 'Edited queued question' } }));
        fixture.rpc.mockRejectedValueOnce(new Error('这条消息已被修改，请刷新队列'));
        const save = root.root.findAllByType('button').find((button: any) => button.children.includes('保存'));
        await act(async () => save.props.onClick());
        expect(fixture.rpc).toHaveBeenCalledWith('session', 'codex-queue', { action: 'update', id: 'input-1', revision: 4, text: 'Edited queued question' });
        expect(root.root.findByType('textarea').props.value).toBe('Edited queued question');
        expect(root.root.findAll((node: any) => node.props.role === 'alert')[0].children).toContain('这条消息已被修改，请刷新队列');
    });
    it('dismisses the queue with Escape before any task interruption handler can run', async () => {
        await mount(); await click('查看待发送队列');
        const abort = vi.fn(); document.addEventListener('keydown', abort);
        const escape = Object.assign(new Event('keydown', { cancelable: true }), { key: 'Escape' });
        await act(async () => document.dispatchEvent(escape));
        expect(escape.defaultPrevented).toBe(true);
        expect(abort).not.toHaveBeenCalled();
        expect(fixture.rpc).not.toHaveBeenCalled();
        expect(root.root.findAllByType('section')).toHaveLength(0);
    });
});
