import { describe, it, expect, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import { createCodexQuotaController } from './codexQuota';

function fixture() {
    let now = 1_800_000_000_000;
    let email = 'quota@example.test';
    let failAfterReset = false;
    let consumed = false;
    const calls: { method: string; params: any }[] = [];
    const limits = {
        accountId: 'account-one',
        rateLimits: { limitId: 'codex', primary: { usedPercent: 7, windowDurationMins: 10080, resetsAt: now / 1000 + 1000 }, secondary: null },
        rateLimitResetCredits: { availableCount: 4, credits: null },
    };
    const client = {
        connect: vi.fn(async () => undefined), disconnect: vi.fn(async () => undefined),
        requestRaw: vi.fn(async (method: string, params: any) => {
            calls.push({ method, params });
            if (method === 'account/read') return { account: { type: 'chatgpt', email, planType: 'pro' } };
            if (method === 'account/rateLimits/read') {
                if (consumed && failAfterReset) throw new Error('network failure');
                return structuredClone(limits);
            }
            if (method.endsWith('/consume')) {
                if (consumed) return { outcome: 'alreadyRedeemed' };
                consumed = true;
                limits.rateLimitResetCredits.availableCount--;
                limits.rateLimits.primary.usedPercent = 0;
                return { outcome: 'reset' };
            }
            throw new Error('Unexpected native call');
        }),
    };
    const controller = createCodexQuotaController({ now: () => now, client: () => client as any });
    const request = async () => {
        const response = await controller.read();
        if (!response.success) throw new Error(response.error);
        return { confirmed: true as const, expectedAccountKey: response.snapshot.accountKey, idempotencyKey: randomUUID() };
    };
    return { controller, client, calls, limits, request, tick: (ms: number) => { now += ms; }, changeAccount: () => { email = 'other@example.test'; }, failRefresh: () => { failAfterReset = true; } };
}

describe('Codex machine quota', () => {
    it('deduplicates reads, caches for one minute and allows an immediate manual refresh', async () => {
        const f = fixture();
        const [a, b] = await Promise.all([f.controller.read(), f.controller.read()]);
        expect(a).toEqual(b);
        expect(f.client.connect).toHaveBeenCalledTimes(1);
        f.tick(59_999); await f.controller.read();
        expect(f.client.connect).toHaveBeenCalledTimes(1);
        f.tick(1); await f.controller.read();
        expect(f.client.connect).toHaveBeenCalledTimes(2);
        await f.controller.read(true);
        expect(f.client.connect).toHaveBeenCalledTimes(3);
        expect(f.calls.some(call => /thread|turn/.test(call.method))).toBe(false);
        expect(f.client.disconnect).toHaveBeenCalledTimes(3);
    });

    it('invalidates cached data at a quota reset before the minute expires', async () => {
        const f = fixture();
        f.limits.rateLimits.primary.resetsAt = 1_800_000_010;
        await f.controller.read(); f.tick(10_001); await f.controller.read();
        expect(f.client.connect).toHaveBeenCalledTimes(2);
    });

    it('requires explicit confirmation and refuses a changed provider account', async () => {
        const f = fixture(), request = await f.request();
        expect((await f.controller.reset({ ...request, confirmed: false })).success).toBe(false);
        f.changeAccount();
        const result = await f.controller.reset(request);
        expect(result).toMatchObject({ success: false, error: expect.stringContaining('账户已变化') });
        expect(f.calls.filter(call => call.method.endsWith('/consume'))).toHaveLength(0);
    });

    it('consumes once across duplicate submissions and reads actual post-reset limits', async () => {
        const f = fixture(), request = await f.request();
        const [a, b] = await Promise.all([f.controller.reset(request), f.controller.reset(request)]);
        expect(a).toEqual(b);
        expect(a).toMatchObject({ success: true, outcome: 'reset', snapshot: { resetCredits: { availableCount: 3 }, buckets: [{ primary: { usedPercent: 0 } }] } });
        expect(f.calls.filter(call => call.method.endsWith('/consume'))).toEqual([{ method: 'account/rateLimitResetCredit/consume', params: { idempotencyKey: request.idempotencyKey } }]);
        expect(await f.controller.read()).toMatchObject({ success: true, snapshot: { resetCredits: { availableCount: 3 } } });
        await f.controller.reset(request);
        expect(f.calls.filter(call => call.method.endsWith('/consume'))).toHaveLength(1);
    });

    it('keeps a confirmed reset outcome when the following refresh fails', async () => {
        const f = fixture(), request = await f.request(); f.failRefresh();
        const result = await f.controller.reset(request);
        expect(result).toMatchObject({ success: true, outcome: 'reset', refreshError: expect.stringContaining('最新额度读取失败') });
        expect(result).not.toHaveProperty('snapshot');
        await f.controller.reset(request);
        expect(f.calls.filter(call => call.method.endsWith('/consume'))).toHaveLength(1);
    });

    it('reuses the provider key after an ambiguous response, even when the last credit was consumed', async () => {
        const f = fixture(), request = await f.request();
        f.limits.rateLimitResetCredits.availableCount = 1;
        const original = f.client.requestRaw.getMockImplementation()!;
        let lost = true;
        f.client.requestRaw.mockImplementation(async (method, params) => {
            const value = await original(method, params);
            if (method.endsWith('/consume') && lost) { lost = false; throw new Error('timed out'); }
            return value;
        });
        expect(await f.controller.reset(request)).toMatchObject({ success: false });
        expect(await f.controller.reset(request)).toMatchObject({ success: true, outcome: 'alreadyRedeemed', snapshot: { resetCredits: { availableCount: 0 } } });
        const consumes = f.calls.filter(call => call.method.endsWith('/consume'));
        expect(consumes).toHaveLength(2);
        expect(consumes[0].params).toEqual(consumes[1].params);
    });
});
