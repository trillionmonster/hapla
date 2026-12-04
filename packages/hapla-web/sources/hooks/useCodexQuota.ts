import * as React from 'react';
import { AppState } from 'react-native';
import type { CodexQuotaResetRequest, CodexQuotaSnapshot } from '@hapla/wire';
import { readCodexQuota, resetCodexQuota } from '@/sync/codexQuota';

const resetNotices = {
    reset: '额度已重置，已消耗 1 次重置机会。',
    alreadyRedeemed: '这次重置已处理，没有重复消耗机会。',
    nothingToReset: '当前没有可重置的额度窗口，未消耗机会。',
    noCredit: '当前账户没有可用的重置机会。',
};

export function quotaError(error: unknown): string {
    const message = error instanceof Error ? error.message : '';
    if (/RPC method not available|RPC_METHOD_NOT_FOUND|not registered|method not found/i.test(message)) return '此执行器尚不支持额度功能，请升级 Hapla CLI 后重试。';
    if (/socket|not connected|offline|timed?\s*out|timeout/i.test(message)) return '连接中断或请求超时，请重试。若刚提交过重置，请重试同一次操作以核对结果。';
    return message || '请求失败，请重试。';
}

/** Kept only in screen memory; account switching never persists quota data. */
export function useCodexQuota(machineId: string, online: boolean, focused: boolean) {
    const [snapshot, setSnapshot] = React.useState<CodexQuotaSnapshot | null>(null);
    const [pending, setPending] = React.useState<'read' | 'reset' | null>(null);
    const [error, setError] = React.useState<string | null>(null);
    const [notice, setNotice] = React.useState<string | null>(null);
    const [now, setNow] = React.useState(Date.now);
    const [foreground, setForeground] = React.useState(() => AppState.currentState !== 'background' && (typeof document === 'undefined' || !document.hidden));
    const runRef = React.useRef<((request?: CodexQuotaResetRequest | boolean) => Promise<boolean>) | null>(null);

    React.useEffect(() => {
        const update = () => setForeground(AppState.currentState !== 'background' && AppState.currentState !== 'inactive' && (typeof document === 'undefined' || !document.hidden));
        const subscription = AppState.addEventListener('change', update);
        if (typeof document !== 'undefined') document.addEventListener('visibilitychange', update);
        return () => {
            subscription.remove();
            if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', update);
        };
    }, []);

    React.useEffect(() => {
        let active = true;
        let busy = false;
        let timer: ReturnType<typeof setTimeout> | undefined;
        const enabled = online && focused && foreground;
        async function execute(request?: CodexQuotaResetRequest | boolean) {
            if (!active || !enabled || busy) return false;
            busy = true;
            clearTimeout(timer);
            const resetting = typeof request === 'object';
            setPending(resetting ? 'reset' : 'read');
            setError(null);
            if (resetting) setNotice(null);
            let next = Date.now() + 60_000;
            try {
                const response = resetting ? await resetCodexQuota(machineId, request) : await readCodexQuota(machineId, request === true);
                if (!active) return false;
                if (!response.success) throw new Error(response.error);
                if ('outcome' in response) {
                    setNotice(resetNotices[response.outcome]);
                    if (response.refreshError) setError(response.refreshError);
                }
                if (response.snapshot) {
                    setSnapshot(response.snapshot);
                    next = response.snapshot.fetchedAt + 60_000;
                    for (const bucket of response.snapshot.buckets) {
                        for (const window of [bucket.primary, bucket.secondary]) {
                            if (window?.resetsAt && window.resetsAt * 1000 > Date.now()) next = Math.min(next, window.resetsAt * 1000);
                        }
                    }
                }
                return true;
            } catch (reason) {
                if (active) setError(quotaError(reason));
                return false;
            } finally {
                if (active) {
                    busy = false;
                    setPending(null);
                    setNow(Date.now());
                    timer = setTimeout(() => { void execute(); }, Math.max(1000, Math.min(60_000, next - Date.now())));
                }
            }
        }
        runRef.current = execute;
        if (enabled) void execute();
        else setPending(null);
        const clock = enabled ? setInterval(() => setNow(Date.now()), 10_000) : undefined;
        return () => { active = false; clearTimeout(timer); clearInterval(clock); runRef.current = null; };
    }, [machineId, online, focused, foreground]);

    return { snapshot, pending, error, notice, now, refresh: () => runRef.current?.(true), reset: (request: CodexQuotaResetRequest) => runRef.current?.(request) };
}
