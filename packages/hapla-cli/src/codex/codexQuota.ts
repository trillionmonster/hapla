import { createHash } from 'node:crypto';
import { z } from 'zod';
import { CodexQuotaResetRequestSchema } from '@hapla/wire';
import type { CodexQuotaReadResponse, CodexQuotaResetResponse, CodexQuotaSnapshot } from '@hapla/wire';
import { CodexAppServerClient } from './codexAppServerClient';

const windowSchema = z.object({
    usedPercent: z.number().finite().nonnegative(),
    windowDurationMins: z.number().positive().nullish(),
    resetsAt: z.number().int().nonnegative().nullish(),
});
const bucketSchema = z.object({
    limitId: z.string().nullish(), limitName: z.string().nullish(), planType: z.string().nullish(),
    primary: windowSchema.nullish(), secondary: windowSchema.nullish(),
    credits: z.object({ hasCredits: z.boolean(), unlimited: z.boolean(), balance: z.string().nullish() }).nullish(),
});
const limitsSchema = z.object({
    accountId: z.string().nullish(),
    rateLimits: bucketSchema.nullish(),
    rateLimitsByLimitId: z.record(z.string(), bucketSchema).nullish(),
    rateLimitResetCredits: z.object({
        availableCount: z.number().int().nonnegative(),
        credits: z.array(z.object({ id: z.string().min(1), status: z.string(), expiresAt: z.number().nullish() })).nullish(),
    }).nullish(),
});
const accountSchema = z.object({ account: z.object({ type: z.string(), email: z.string().nullish(), planType: z.string().nullish() }).nullable() });
const outcomeSchema = z.object({ outcome: z.enum(['reset', 'alreadyRedeemed', 'nothingToReset', 'noCredit']) });
const CACHE_MS = 60_000;

type QuotaClient = Pick<CodexAppServerClient, 'connect' | 'disconnect' | 'requestRaw'>;

function explain(error: unknown): string {
    const message = error instanceof Error ? error.message : '';
    if (/账户已变化/.test(message)) return message;
    if (/ChatGPT 账户/.test(message)) return message;
    if (/method not found|unknown variant|not supported|not available/i.test(message)) return '此执行器的 Codex 尚不支持额度查询或重置，请升级 Codex CLI 后重试。';
    if (/401|403|unauthori[sz]ed|authentication|not logged in/i.test(message)) return 'Codex 登录已失效，请在此执行器中重新登录后刷新。';
    if (/timeout|timed out/i.test(message)) return 'Codex 请求超时，请重试；重置请求将沿用同一次操作编号。';
    return '无法读取或更新 Codex 额度，请检查此执行器的 Codex 登录与网络后重试。';
}

/** Machine-scoped credentials and cache; never starts a thread or an agent turn. */
export function createCodexQuotaController(options: { client?: () => QuotaClient; now?: () => number } = {}) {
    const clientFactory = options.client ?? (() => new CodexAppServerClient());
    const now = options.now ?? Date.now;
    let cached: CodexQuotaSnapshot | null = null;
    let reading: Promise<CodexQuotaReadResponse> | null = null;
    let resetting: Promise<CodexQuotaResetResponse> | null = null;
    const receipts = new Map<string, { request: string; result: Promise<CodexQuotaResetResponse> }>();

    async function withClient<T>(run: (client: QuotaClient) => Promise<T>): Promise<T> {
        const client = clientFactory();
        // Also bound initialization, which may wait for an unreachable provider.
        let timer: ReturnType<typeof setTimeout> | undefined;
        try {
            return await Promise.race([
                (async () => { await client.connect(); return run(client); })(),
                new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('Codex request timed out')), 35_000); }),
            ]);
        } finally {
            clearTimeout(timer);
            await client.disconnect().catch(() => undefined);
        }
    }

    async function fetchSnapshot(client: QuotaClient): Promise<CodexQuotaSnapshot> {
        const { account } = accountSchema.parse(await client.requestRaw('account/read', { refreshToken: false }, 15_000));
        if (account?.type !== 'chatgpt') throw new Error('请在此执行器中使用 ChatGPT 账户登录 Codex 后查看额度。');
        const limits = limitsSchema.parse(await client.requestRaw('account/rateLimits/read', undefined, 15_000));
        const entries = Object.entries(limits.rateLimitsByLimitId ?? {});
        if (!entries.length && limits.rateLimits) entries.push([limits.rateLimits.limitId ?? 'codex', limits.rateLimits]);
        if (!entries.length) throw new Error('Codex returned no quota buckets');
        return {
            fetchedAt: now(),
            accountKey: createHash('sha256').update(JSON.stringify([limits.accountId ?? null, account])).digest('hex'),
            email: account.email ?? null,
            planType: account.planType ?? limits.rateLimits?.planType ?? null,
            buckets: entries.map(([id, bucket]) => ({
                id, name: bucket.limitName ?? null,
                primary: bucket.primary ? { ...bucket.primary, windowDurationMins: bucket.primary.windowDurationMins ?? null, resetsAt: bucket.primary.resetsAt ?? null } : null,
                secondary: bucket.secondary ? { ...bucket.secondary, windowDurationMins: bucket.secondary.windowDurationMins ?? null, resetsAt: bucket.secondary.resetsAt ?? null } : null,
                credits: bucket.credits ? { ...bucket.credits, balance: bucket.credits.balance ?? null } : null,
            })),
            resetCredits: limits.rateLimitResetCredits ? {
                availableCount: limits.rateLimitResetCredits.availableCount,
                credits: limits.rateLimitResetCredits.credits?.filter(credit => credit.status === 'available')
                    .map(credit => ({ id: credit.id, expiresAt: credit.expiresAt ?? null })) ?? null,
            } : null,
        };
    }

    function read(force = false): Promise<CodexQuotaReadResponse> {
        if (resetting) return resetting.then(() => read(force));
        if (reading) return reading;
        const resetTimes = cached?.buckets.flatMap(bucket => [bucket.primary?.resetsAt, bucket.secondary?.resetsAt])
            .filter((value): value is number => value != null && value * 1000 > cached!.fetchedAt) ?? [];
        const expiresAt = cached ? Math.min(cached.fetchedAt + CACHE_MS, ...resetTimes.map(seconds => seconds * 1000)) : 0;
        if (!force && cached && now() >= cached.fetchedAt && now() < expiresAt) return Promise.resolve({ success: true, snapshot: cached });
        reading = withClient(async client => {
            cached = await fetchSnapshot(client);
            return { success: true as const, snapshot: cached };
        }).catch(error => {
            cached = null;
            return { success: false as const, error: explain(error) };
        }).finally(() => { reading = null; });
        return reading;
    }

    function reset(input: unknown): Promise<CodexQuotaResetResponse> {
        const parsed = CodexQuotaResetRequestSchema.safeParse(input);
        if (!parsed.success) return Promise.resolve({ success: false, error: '请先确认重置，并提供有效的账户与操作编号。' });
        const request = parsed.data;
        const fingerprint = JSON.stringify(request);
        const receipt = receipts.get(request.idempotencyKey);
        if (receipt) return receipt.request === fingerprint ? receipt.result : Promise.resolve({ success: false, error: '此操作编号已用于其他重置请求，请刷新后重试。' });
        if (resetting) return Promise.resolve({ success: false, error: '此执行器正在处理重置，请稍后刷新额度。' });
        const result = (async (): Promise<CodexQuotaResetResponse> => {
            if (reading) await reading;
            cached = null;
            return withClient(async client => {
                const before = await fetchSnapshot(client);
                if (before.accountKey !== request.expectedAccountKey) throw new Error('Codex 登录账户已变化，请刷新额度后重新确认。');
                // Always ask the provider to resolve this same idempotent operation,
                // even if a previous, unacknowledged attempt consumed the last credit.
                const { outcome } = outcomeSchema.parse(await client.requestRaw('account/rateLimitResetCredit/consume', {
                    idempotencyKey: request.idempotencyKey,
                    ...(request.creditId ? { creditId: request.creditId } : {}),
                }, 15_000));
                try {
                    cached = await fetchSnapshot(client);
                    return { success: true, outcome, snapshot: cached };
                } catch {
                    return { success: true, outcome, refreshError: '重置结果已返回，但最新额度读取失败，请刷新额度。' };
                }
            });
        })().catch(error => ({ success: false as const, error: explain(error) })).finally(() => { resetting = null; });
        resetting = result;
        receipts.set(request.idempotencyKey, { request: fingerprint, result });
        // Failed transport attempts may be retried with the same provider key.
        void result.then(response => { if (!response.success) receipts.delete(request.idempotencyKey); });
        if (receipts.size > 128) receipts.delete(receipts.keys().next().value!);
        return result;
    }
    return { read, reset };
}
