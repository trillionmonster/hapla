import * as React from 'react';
import { v4 as uuidv4 } from 'uuid';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useSession } from '@/sync/storage';
import { apiSocket } from '@/sync/apiSocket';
import { layout } from './layout';
import { deliveryHints, deliveryLabels, isRecoveredInput, type ComposerDelivery, type CodexFollowupControlsProps } from './codexFollowupModes';
import { useCodexFollowupStyle } from './codexFollowupStyle';
import './codexFollowups.css';
import { sessionDeliveryModes, sessionInputQueue, sessionSideChats, sessionInputMethod } from './sessionInputCapabilities';
import { ComposerPopup } from './ComposerPopup.web';

export { deliveryLabels } from './codexFollowupModes';
export type { ComposerDelivery } from './codexFollowupModes';
const modeIcons = { steer: 'chatbubble-outline', queue: 'layers-outline', btw: 'chatbubbles-outline', replace: 'stop-circle-outline' } as const;
type Popup = 'mode' | 'queue' | 'more' | 'review' | null;

export function CodexFollowupControls(props: CodexFollowupControlsProps) {
    const style = useCodexFollowupStyle();
    const session = useSession(props.sessionId);
    const acp = session?.metadata?.flavor === 'antigravity' ? session.metadata.acp : undefined;
    const isAcp = session?.metadata?.flavor === 'antigravity';
    const queue = sessionInputQueue(session);
    const managedQueue = !isAcp || !!acp?.inputCapabilities?.queue;
    const sideEnabled = !isAcp || !!acp?.inputCapabilities?.sideChats;
    const queueMethod = sessionInputMethod(session, 'queue');
    const chats = sessionSideChats(session);
    const runningSides = chats.filter(chat => chat.status === 'running' || chat.status === 'stopping').length;
    const root = React.useRef<HTMLDivElement>(null);
    const popupRef = React.useRef<HTMLDivElement>(null);
    const modeButton = React.useRef<HTMLButtonElement>(null);
    const [popup, setPopup] = React.useState<Popup>(null);
    const [busy, setBusy] = React.useState(false);
    const [error, setError] = React.useState('');
    const [edit, setEdit] = React.useState<{ id: string; revision: number; text: string } | null>(null);
    const [reviewType, setReviewType] = React.useState<'uncommittedChanges' | 'baseBranch' | 'commit' | 'custom'>('uncommittedChanges');
    const [reviewValue, setReviewValue] = React.useState('');
    const [notice, setNotice] = React.useState('');
    const operationId = React.useRef<{ key: string; id: string } | null>(null);
    const runtime = session?.agentState?.codexRuntime;
    const pendingItems = queue?.items.filter(item => !isRecoveredInput(item)) ?? [];
    const recoveredItems = queue?.items.filter(isRecoveredInput) ?? [];
    const legacyRecovery = recoveredItems.some(item => item.recoveryRequired !== true);
    const count = managedQueue ? pendingItems.length : acp?.queuedCount ?? 0;
    const modes = sessionDeliveryModes(session);

    React.useEffect(() => {
        if (props.actionsRequest) { setPopup('more'); setError(''); }
    }, [props.actionsRequest]);

    React.useLayoutEffect(() => {
        if (popup === 'mode' || popup === 'more') {
            const selected = popupRef.current?.querySelector<HTMLElement>('[aria-checked="true"]')
                ?? popupRef.current?.querySelector<HTMLElement>('button');
            selected?.focus();
        }
    }, [popup]);
    React.useEffect(() => {
        if (!popup) return;
        const outside = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node) && !popupRef.current?.contains(event.target as Node)) setPopup(null); };
        const escape = (event: KeyboardEvent) => {
            if (event.key !== 'Escape' || event.defaultPrevented) return;
            event.preventDefault(); event.stopImmediatePropagation(); setPopup(null); modeButton.current?.focus();
        };
        document.addEventListener('pointerdown', outside);
        document.addEventListener('keydown', escape, true);
        return () => { document.removeEventListener('pointerdown', outside); document.removeEventListener('keydown', escape, true); };
    }, [popup]);

    const action = async (method: string, params: unknown) => {
        setBusy(true); setError('');
        try { await apiSocket.sessionCommand(props.sessionId, method, params); setEdit(null); return true; }
        catch (problem) { setError(problem instanceof Error ? problem.message : '操作失败，请重试'); setPopup(method === queueMethod ? 'queue' : null); return false; }
        finally { setBusy(false); }
    };
    const submitOperation = async (operation: 'review' | 'compact') => {
        if (!runtime?.epoch || !runtime.threadId) { setError('会话尚未就绪，请稍候重试'); return; }
        const target = reviewType === 'baseBranch' ? { type: reviewType, branch: reviewValue.trim() }
            : reviewType === 'commit' ? { type: reviewType, sha: reviewValue.trim(), title: null }
            : reviewType === 'custom' ? { type: reviewType, instructions: reviewValue.trim() }
            : { type: reviewType };
        const request = { epoch: runtime.epoch, threadId: runtime.threadId,
            action: operation === 'compact' ? { operation } : { operation, target } };
        const key = JSON.stringify(request);
        if (operationId.current?.key !== key) operationId.current = { key, id: uuidv4() };
        setBusy(true); setError(''); setNotice('');
        try {
            await apiSocket.sessionCommand(props.sessionId, 'codex-thread-operation', { ...request, id: operationId.current.id });
            operationId.current = null; setPopup(null);
            setNotice(operation === 'compact' ? '压缩上下文已加入队列' : '代码审查已加入队列');
        } catch (problem) { setError(problem instanceof Error ? problem.message : '操作失败，请重试'); }
        finally { setBusy(false); }
    };
    const icon = (name: React.ComponentProps<typeof Ionicons>['name'], size = 16) => <Ionicons name={name} size={size} color="currentColor" aria-hidden />;
    const smallAction = (label: string, name: React.ComponentProps<typeof Ionicons>['name'], onClick: () => void, danger = false) =>
        <button type="button" className={`hapla-followup-icon${danger ? ' is-danger' : ''}`} aria-label={label} title={label} disabled={busy} onClick={onClick}>{icon(name)}</button>;
    const toggle = (next: Popup) => { setPopup(current => current === next ? null : next); setError(''); };
    const chooseMode = async (mode: ComposerDelivery) => {
        setBusy(true); setError('');
        try { await props.onMode(mode); setPopup(null); modeButton.current?.focus(); }
        catch (problem) { setError(problem instanceof Error ? problem.message : '切换失败，请重试'); }
        finally { setBusy(false); }
    };
    const menuKeys = (event: React.KeyboardEvent<HTMLDivElement>) => {
        if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
        event.preventDefault();
        const buttons = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'));
        const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
        buttons[event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1 : (index + (event.key === 'ArrowUp' ? -1 : 1) + buttons.length) % buttons.length]?.focus();
    };

    const queueRow = (item: NonNullable<typeof queue>['items'][number], index: number) => <div key={item.id} className="hapla-followup-queue-row">
        <span className="hapla-followup-order">{isRecoveredInput(item) ? '↳' : String(index + 1).padStart(2, '0')}</span>
        <div className="hapla-followup-queue-copy">
            {edit?.id === item.id ? <><textarea aria-label="编辑排队消息" autoFocus value={edit.text} onChange={event => setEdit({ ...edit, text: event.target.value })} rows={3} /><div className="hapla-followup-edit-actions"><button type="button" disabled={busy} onClick={() => void action(queueMethod, { action: 'update', id: item.id, revision: edit.revision, text: edit.text })}>保存</button><button type="button" onClick={() => setEdit(null)}>取消</button></div></> : <p>{item.message}</p>}
            {item.error && !isRecoveredInput(item) && <div className="hapla-followup-error">{item.error}</div>}
        </div>
        <div className="hapla-followup-row-actions">
            {smallAction('修改', 'create-outline', () => setEdit({ id: item.id, revision: item.revision, text: item.message }))}
            {!isRecoveredInput(item) && index > 0 && smallAction('上移', 'arrow-up', () => { const ids = queue!.items.map(entry => entry.id); const a = ids.indexOf(item.id), b = ids.indexOf(pendingItems[index - 1].id); [ids[a], ids[b]] = [ids[b], ids[a]]; void action(queueMethod, { action: 'reorder', ids }); })}
            {smallAction(isRecoveredInput(item) ? '确认重新发送' : '立即发送', 'arrow-forward', () => void action(queueMethod, { action: 'inject', id: item.id, revision: item.revision }))}
            {smallAction('删除', 'trash-outline', () => void action(queueMethod, { action: 'remove', id: item.id, revision: item.revision }), true)}
        </div>
                </div>;

    return <div ref={root} className={`hapla-followup-shell${props.embedded ? ' is-composer-inline' : ''}`} style={{ ...style, maxWidth: layout.maxWidth }}>
        <div className="hapla-followup-toolbar" aria-label="追问工具栏">
            <div className="hapla-followup-delivery">
                <button ref={modeButton} type="button" className={`hapla-followup-mode${props.mode === 'replace' ? ' is-danger' : ''}`} aria-label="选择发送方式" aria-haspopup="menu" aria-expanded={popup === 'mode'} title={deliveryHints[props.mode]} onClick={() => toggle('mode')} onKeyDown={event => { if (event.key === 'ArrowDown') { event.preventDefault(); setPopup('mode'); } }}>
                    {icon(modeIcons[props.mode])}<span>{props.embedded ? ({ steer: '追问', queue: '排队', btw: '旁问', replace: '替换' }[props.mode]) : deliveryLabels[props.mode]}</span>{icon('chevron-down', 12)}
                </button>
                <span className="hapla-followup-hint">{props.mode === 'btw' ? '发往独立旁聊' : props.mode === 'queue' ? '当前任务结束后处理' : props.mode === 'replace' ? '停止后开始新一轮' : 'Enter 发送 · Tab 排队'}</span>
            </div>
            <div className="hapla-followup-tools">
                <button type="button" className="hapla-followup-tool" aria-label="查看待发送队列" aria-expanded={popup === 'queue'} onClick={() => toggle('queue')}>
                    {icon('layers-outline')}<span>队列</span>{count > 0 && <span className="hapla-followup-count">{count}</span>}{recoveredItems.length > 0 && <span className="hapla-followup-recovery-count">待确认 {recoveredItems.length}</span>}{queue?.paused && count > 0 && <span className="hapla-followup-paused" aria-label="队列已暂停" />}
                </button>
                {sideEnabled && <button type="button" className={`hapla-followup-tool${props.sidePanelOpen ? ' is-active' : ''}`} aria-label="打开旁问侧栏" aria-pressed={props.sidePanelOpen} onClick={() => props.onSidePanel?.()}>
                    {icon('chatbubbles-outline')}<span>旁问</span>{runningSides > 0 && <span className="hapla-followup-live" aria-label="旁问正在回答" />}
                </button>}
                {!isAcp && <button type="button" className="hapla-followup-icon hapla-followup-more-trigger" aria-label="更多会话操作" aria-haspopup="menu" aria-expanded={popup === 'more'} onClick={() => toggle('more')}>{icon('ellipsis-horizontal')}</button>}
            </div>
        </div>

        {popup === 'mode' && <ComposerPopup anchor={root} popupRef={popupRef} width={310} offset={props.embedded ? -40 : 0} style={style} className="hapla-followup-menu hapla-followup-mode-menu" role="menu" aria-label="发送方式" onKeyDown={menuKeys}>
            {modes.map(mode => <button key={mode} type="button" role="menuitemradio" aria-checked={props.mode === mode} aria-label={deliveryLabels[mode]} disabled={busy} className={`hapla-followup-option${mode === 'replace' ? ' is-danger has-divider' : ''}`} onClick={() => void chooseMode(mode)}>
                {icon(modeIcons[mode], 18)}<span><strong>{deliveryLabels[mode]}</strong><small>{deliveryHints[mode]}</small></span>{props.mode === mode && icon('checkmark')}
            </button>)}
            {!!error && <div className="hapla-followup-error" role="alert">{error}</div>}
        </ComposerPopup>}
        {!isAcp && popup === 'more' && <ComposerPopup anchor={root} popupRef={popupRef} width={285} style={style} className="hapla-followup-menu hapla-followup-more-menu" role="menu" aria-label="更多会话操作" onKeyDown={menuKeys}>
            <div className="hapla-session-menu-heading">会话工具</div>
            <button type="button" role="menuitem" aria-label="新分支" className="hapla-followup-option" disabled={busy} onClick={() => { setPopup(null); modeButton.current?.focus(); void action('codex-thread-fork-current', {}); }}>
                {icon('git-branch-outline', 18)}<span><strong>新分支</strong><small>保留当前任务，创建独立分支</small></span>
            </button>
            <button type="button" role="menuitem" aria-label="代码审查" className="hapla-followup-option" disabled={busy || !runtime?.threadId} onClick={() => { setPopup('review'); setError(''); }}>
                {icon('scan-outline', 18)}<span><strong>代码审查</strong><small>审查改动、分支或指定提交</small></span>
            </button>
            <button type="button" role="menuitem" aria-label="压缩上下文" className="hapla-followup-option" disabled={busy || !runtime?.threadId} onClick={() => void submitOperation('compact')}>
                {icon('contract-outline', 18)}<span><strong>压缩上下文</strong><small>保留摘要，为后续对话腾出空间</small></span>
            </button>
        </ComposerPopup>}
        {!isAcp && popup === 'review' && <ComposerPopup anchor={root} popupRef={popupRef} width={380} style={style} role="region" className="hapla-followup-menu hapla-review-panel" aria-label="代码审查设置">
            <header><div><strong>代码审查</strong><p>使用当前会话设置，按队列顺序执行。</p></div>{smallAction('关闭代码审查', 'close', () => setPopup(null))}</header>
            <label>审查范围<select autoFocus aria-label="审查范围" value={reviewType} onChange={event => { setReviewType(event.target.value as typeof reviewType); setReviewValue(''); setError(''); }}>
                <option value="uncommittedChanges">未提交的改动</option><option value="baseBranch">与分支比较</option><option value="commit">指定提交</option><option value="custom">自定义要求</option>
            </select></label>
            {reviewType !== 'uncommittedChanges' && <label>{reviewType === 'baseBranch' ? '目标分支' : reviewType === 'commit' ? '提交标识' : '审查要求'}
                <textarea aria-label="审查目标" rows={reviewType === 'custom' ? 4 : 2} maxLength={reviewType === 'custom' ? 16000 : 512} value={reviewValue} onChange={event => setReviewValue(event.target.value)} placeholder={reviewType === 'baseBranch' ? '例如 main' : reviewType === 'commit' ? '例如 HEAD 或提交 SHA' : '说明要重点检查的问题'} />
            </label>}
            {!!error && <div className="hapla-followup-error" role="alert">{error}</div>}
            <button type="button" className="hapla-review-submit" disabled={busy || (reviewType !== 'uncommittedChanges' && !reviewValue.trim())} onClick={() => void submitOperation('review')}>{busy ? '正在提交…' : '开始审查'}</button>
        </ComposerPopup>}
        {popup === 'queue' && <ComposerPopup anchor={root} popupRef={popupRef} width={props.embedded ? 340 : root.current?.offsetWidth ?? 800} offset={props.embedded ? -40 : 0} style={style} role="region" className="hapla-followup-queue" aria-label="待发送队列">
            <header><div><strong>待发送</strong><span>{count} 条{queue?.paused ? ' · 已暂停' : ''}</span></div><div className="hapla-followup-tools">
                {managedQueue && <button type="button" className="hapla-followup-text-action" disabled={busy || (queue?.paused && !count)} onClick={() => void action(queueMethod, queue?.paused && legacyRecovery ? { action: 'start', id: pendingItems[0]?.id } : { action: queue?.paused ? 'start' : 'pause' })}>{icon(queue?.paused ? 'play-outline' : 'pause-outline', 14)}{queue?.paused ? legacyRecovery && count ? '发送下一条' : '继续队列' : '暂停队列'}</button>}
                {smallAction('收起队列', 'close', () => setPopup(null))}
            </div></header>
            {!!error && <div className="hapla-followup-error" role="alert">{error}</div>}
            <div className="hapla-followup-queue-list">
                {!count && !recoveredItems.length && <div className="hapla-followup-empty">没有待发送的消息<span>在输入框按 Tab，或选择“排队下一轮”。</span></div>}
                {!managedQueue && count > 0 && <div className="hapla-followup-empty">{count} 条消息等待处理<span>当前任务结束后，按发送顺序逐条处理。</span></div>}
                {pendingItems.map(queueRow)}
                {recoveredItems.length > 0 && <details className="hapla-followup-recovery" aria-label="重启后待确认消息">
                    <summary>重启后待确认 <span>{recoveredItems.length} 条</span></summary>
                    <p>无法确认这些消息是否已经送达。请核对对话记录，再逐条选择重新发送或删除。</p>
                    {recoveredItems.map(queueRow)}
                </details>}
            </div>
        </ComposerPopup>}
        {!!error && popup !== 'mode' && popup !== 'queue' && popup !== 'review' && <div className="hapla-followup-error" role="alert">{error}</div>}
        {!!notice && <div className="hapla-operation-notice" role="status">{notice}</div>}
    </div>;
}

export const SessionFollowupControls = CodexFollowupControls;
