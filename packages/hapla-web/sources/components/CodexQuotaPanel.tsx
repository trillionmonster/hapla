import * as React from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import { v4 as uuid } from 'uuid';
import { StyleSheet, useUnistyles } from 'react-native-unistyles';
import type { CodexQuotaResetRequest, CodexQuotaSnapshot, CodexQuotaWindow } from '@hapla/wire';
import { ItemGroup } from './ItemGroup';
import { Typography } from '@/constants/Typography';
import { Modal } from '@/modal';
import { useCodexQuota } from '@/hooks/useCodexQuota';

function timestamp(seconds: number | null): string {
    return seconds === null ? '暂未提供' : new Date(seconds * 1000).toLocaleString('zh-CN', { hour12: false, timeZoneName: 'short' });
}
function remaining(seconds: number | null, now: number): string {
    if (seconds === null) return '重置时间暂未提供';
    const mins = Math.ceil((seconds * 1000 - now) / 60_000);
    if (mins <= 0) return '已到重置时间，等待最新额度';
    const days = Math.floor(mins / 1440), hours = Math.floor(mins % 1440 / 60), minutes = mins % 60;
    return `距重置 ${days ? `${days}天 ` : ''}${hours ? `${hours}小时 ` : ''}${minutes}分钟`;
}
function windowName(mins: number | null, fallback: string) {
    if (!mins) return fallback;
    if (mins % 1440 === 0) return `${mins / 1440}天额度`;
    if (mins % 60 === 0) return `${mins / 60}小时额度`;
    return `${mins}分钟额度`;
}
function QuotaWindow({ window, label, now }: { window: CodexQuotaWindow; label: string; now: number }) {
    const { theme } = useUnistyles();
    const left = Math.max(0, Math.min(100, 100 - window.usedPercent));
    return <View style={styles.window}>
        <View style={styles.row}><Text style={styles.label}>{windowName(window.windowDurationMins, label)}</Text><Text style={styles.percent}>剩余 {Number(left.toFixed(1))}%</Text></View>
        <View accessibilityLabel={`${windowName(window.windowDurationMins, label)}剩余 ${left}%`} accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: 100, now: left }} style={styles.track}>
            <View style={{ height: 5, width: `${left}%`, backgroundColor: left <= 10 ? theme.colors.textDestructive : theme.colors.textLink, borderRadius: 3 }} />
        </View>
        <Text style={styles.caption}>{remaining(window.resetsAt, now)}</Text>
        <Text style={styles.caption}>重置于 {timestamp(window.resetsAt)}</Text>
    </View>;
}

// Retain an unacknowledged operation through page reloads. This contains no credentials.
function readPendingReset(machineId: string, accountKey: string): CodexQuotaResetRequest | null {
    const key = `hapla:codex-reset:${machineId}:${accountKey}`;
    try {
        const saved = typeof sessionStorage !== 'undefined' ? sessionStorage.getItem(key) : null;
        if (saved) {
            const value = JSON.parse(saved);
            if (value.confirmed === true && value.expectedAccountKey === accountKey && /^[0-9a-f-]{36}$/i.test(value.idempotencyKey)
                && (value.creditId === undefined || typeof value.creditId === 'string')) return value;
        }
    } catch { /* private browsing can deny storage */ }
    return null;
}
function newReset(snapshot: CodexQuotaSnapshot): CodexQuotaResetRequest {
    const credits = snapshot.resetCredits?.credits?.filter(credit => !credit.expiresAt || credit.expiresAt * 1000 > Date.now());
    const first = credits?.sort((a, b) => (a.expiresAt ?? Infinity) - (b.expiresAt ?? Infinity))[0];
    return { confirmed: true, expectedAccountKey: snapshot.accountKey, idempotencyKey: uuid(), ...(first ? { creditId: first.id } : {}) };
}

export function CodexQuotaPanel({ machineId, machineName, online, focused }: { machineId: string; machineName: string; online: boolean; focused: boolean }) {
    const { theme } = useUnistyles();
    const { snapshot, pending, error, notice, now, refresh, reset } = useCodexQuota(machineId, online, focused);
    const [confirming, setConfirming] = React.useState(false);
    const confirmingRef = React.useRef(false);
    const [operation, setOperation] = React.useState<CodexQuotaResetRequest | null>(null);
    const stale = !!snapshot && (now - snapshot.fetchedAt >= 60_000 || !!error || !online);
    const count = snapshot?.resetCredits?.availableCount;
    const resetDisabled = !online || !!pending || confirming || !snapshot || stale || (!operation && (count == null || count <= 0));

    React.useEffect(() => {
        setOperation(snapshot ? readPendingReset(machineId, snapshot.accountKey) : null);
    }, [snapshot?.accountKey, machineId]);

    async function confirmReset() {
        if (resetDisabled || confirmingRef.current || !snapshot) return;
        confirmingRef.current = true;
        setConfirming(true);
        try {
            const previous = operation?.expectedAccountKey === snapshot.accountKey ? operation : readPendingReset(machineId, snapshot.accountKey);
            const request = previous ?? newReset(snapshot);
            const retry = !!previous;
            const confirmed = await Modal.confirm(retry ? '核对上一次重置？' : '确认重置 Codex 额度？',
                `${machineName}${snapshot.email ? ` · ${snapshot.email}` : ''}\n${retry ? '将使用同一次操作编号重试，不会重复消耗机会。' : `将消耗 1 次重置机会（当前可用 ${count} 次），恢复符合条件的额度窗口。此账户的所有会话共享额度，消耗后无法撤销。`}`,
                { confirmText: retry ? '重试同一次重置' : '确认并消耗 1 次', cancelText: '取消', destructive: true });
            if (!confirmed) return;
            setOperation(request);
            try { if (typeof sessionStorage !== 'undefined') sessionStorage.setItem(`hapla:codex-reset:${machineId}:${request.expectedAccountKey}`, JSON.stringify(request)); } catch { /* optional storage */ }
            if (await reset(request)) {
                try { if (typeof sessionStorage !== 'undefined') sessionStorage.removeItem(`hapla:codex-reset:${machineId}:${request.expectedAccountKey}`); } catch { /* optional storage */ }
                setOperation(null);
            }
        } finally { confirmingRef.current = false; setConfirming(false); }
    }

    return <ItemGroup title="当前账户额度">
        <View testID="codex-quota-panel" style={styles.container}>
            <Text style={styles.label}>{snapshot?.email || '此执行器登录的 Codex 账户'}</Text>
            {snapshot?.planType && <Text style={styles.caption}>套餐：{snapshot.planType}</Text>}
            {!online && <Text style={styles.error}>执行器离线，重新连接后可刷新或重置。</Text>}
            {pending && <View style={styles.row}><ActivityIndicator size="small" color={theme.colors.textLink} /><Text style={styles.caption}>{pending === 'reset' ? '正在核对并重置额度…' : '正在读取最新额度…'}</Text></View>}
            {error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
            {notice && <Text accessibilityLiveRegion="polite" style={styles.label}>{notice}</Text>}
            {snapshot && <>
                <Text style={stale ? styles.error : styles.caption}>{stale ? '数据已过期 · ' : ''}更新于 {new Date(snapshot.fetchedAt).toLocaleString('zh-CN', { hour12: false, timeZoneName: 'short' })}</Text>
                {snapshot.buckets.map(bucket => <View key={bucket.id} style={styles.bucket}>
                    <Text style={styles.label}>{bucket.name || bucket.id}</Text>
                    {bucket.primary && <QuotaWindow window={bucket.primary} label="主要额度" now={now} />}
                    {bucket.secondary && <QuotaWindow window={bucket.secondary} label="次要额度" now={now} />}
                    {!bucket.primary && !bucket.secondary && <Text style={styles.caption}>此额度池暂未提供百分比与重置时间。</Text>}
                    {bucket.credits && <Text style={styles.caption}>积分余额：{bucket.credits.unlimited ? '不限量' : bucket.credits.balance ?? '暂未提供'}</Text>}
                </View>)}
                <Text style={styles.label}>可用重置机会：{count == null ? '暂未提供' : `${count} 次`}</Text>
                {snapshot.resetCredits?.credits?.some(credit => credit.expiresAt != null) ? <Text style={styles.caption}>最近到期：{timestamp(Math.min(...snapshot.resetCredits.credits.map(credit => credit.expiresAt ?? Infinity)))}</Text> : null}
            </>}
            {!snapshot && !pending && !error && online && <Text style={styles.caption}>尚未读取额度，请刷新。</Text>}
            <View style={styles.actions}>
                <Pressable accessibilityRole="button" accessibilityLabel="刷新 Codex 额度" accessibilityState={{ disabled: !online || !!pending || confirming }} disabled={!online || !!pending || confirming} onPress={() => { void refresh(); }} style={[styles.button, (!online || !!pending || confirming) && styles.disabled]}><Text style={styles.link}>刷新额度</Text></Pressable>
                <Pressable accessibilityRole="button" accessibilityLabel="重置 Codex 额度" accessibilityState={{ disabled: resetDisabled }} disabled={resetDisabled} onPress={() => { void confirmReset(); }} style={[styles.button, resetDisabled && styles.disabled]}><Text style={styles.link}>{operation ? '重试同一次重置' : '重置额度…'}</Text></Pressable>
            </View>
            <Text style={styles.caption}>页面打开时每分钟自动刷新，手动刷新会立即查询。时间按本机时区显示。重置前需要确认，实际结果以 Codex 返回为准。</Text>
        </View>
    </ItemGroup>;
}

const styles = StyleSheet.create(theme => ({
    container: { padding: 16, gap: 10 },
    row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' },
    bucket: { gap: 14, paddingVertical: 12, borderTopWidth: 1, borderTopColor: theme.colors.divider },
    window: { gap: 6 },
    label: { ...Typography.default('semiBold'), color: theme.colors.text, fontSize: theme.typography.body.fontSize },
    percent: { ...Typography.default('semiBold'), color: theme.colors.text, fontSize: 20 },
    caption: { ...Typography.default(), color: theme.colors.textSecondary, fontSize: theme.typography.small.fontSize, lineHeight: theme.typography.small.lineHeight },
    error: { ...Typography.default(), color: theme.colors.textDestructive, fontSize: theme.typography.small.fontSize, lineHeight: theme.typography.small.lineHeight },
    track: { height: 5, borderRadius: 3, backgroundColor: theme.colors.divider, overflow: 'hidden' },
    actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, paddingTop: 4 },
    button: { minHeight: 44, paddingHorizontal: 16, justifyContent: 'center', borderWidth: 1, borderColor: theme.colors.divider, borderRadius: 8 },
    link: { ...Typography.default('semiBold'), color: theme.colors.textLink, fontSize: theme.typography.body.fontSize },
    disabled: { opacity: 0.45 },
}));
