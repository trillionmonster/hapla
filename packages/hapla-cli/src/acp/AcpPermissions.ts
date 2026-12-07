import { randomUUID } from 'node:crypto';
import type { ApiSessionClient } from '@/api/apiSession';
import { z } from 'zod';
import type { AcpPermissionMode } from '@hapla/wire';

/** Preserve native option IDs under both explicit and YOLO approval. */
export class AcpPermissions {
    private pending = new Map<string, { options: Array<{ optionId: string; name: string; kind: string }>; resolve: (value: unknown) => void }>();
    constructor(private session: ApiSessionClient, private mode: AcpPermissionMode = 'default') {
        session.rpcHandlerManager.registerHandler('acp-permission', async (raw: unknown) => {
            const data = z.object({ id: z.string(), optionId: z.string().optional(), cancel: z.boolean().optional() }).strict().parse(raw);
            const pending = this.pending.get(data.id);
            if (!pending) throw new Error('This Antigravity permission is no longer pending');
            const option = pending.options.find(row => row.optionId === data.optionId);
            if (!data.cancel && !option) throw new Error('This permission choice is unavailable');
            this.pending.delete(data.id);
            pending.resolve(data.cancel ? { outcome: { outcome: 'cancelled' } } : { outcome: { outcome: 'selected', optionId: option!.optionId } });
            await this.complete(data.id, data.cancel ? 'canceled' : option!.kind.startsWith('allow') ? 'approved' : 'denied');
            return { success: true };
        });
    }
    async setMode(mode: AcpPermissionMode) {
        this.mode = mode;
        if (mode !== 'yolo') return;
        for (const [id, pending] of [...this.pending]) {
            const allow = this.allowedOption(pending.options);
            if (!allow) continue;
            this.pending.delete(id);
            pending.resolve({ outcome: { outcome: 'selected', optionId: allow.optionId } });
            await this.complete(id, 'approved');
        }
    }
    private allowedOption(options: Array<{ optionId: string; kind: string }>) {
        return options.find(option => option.kind === 'allow_once') ?? options.find(option => option.kind === 'allow_always');
    }
    request(params: any): Promise<unknown> {
        if (!Array.isArray(params.options) || !params.options.length || params.options.some((row: any) => typeof row.optionId !== 'string' || typeof row.name !== 'string' || !['allow_once', 'allow_always', 'reject_once', 'reject_always'].includes(row.kind))) throw new Error('Invalid ACP permission options');
        const allow = this.mode === 'yolo' ? this.allowedOption(params.options) : undefined;
        if (allow) return Promise.resolve({ outcome: { outcome: 'selected', optionId: allow.optionId } });
        const id = `acp-${randomUUID()}`;
        return new Promise(resolve => {
            this.pending.set(id, { resolve, options: params.options });
            void Promise.resolve(this.session.updateAgentState(state => ({ ...state, requests: { ...state.requests, [id]: {
                tool: 'AcpPermission', arguments: { title: params.toolCall?.title ?? 'Antigravity permission', toolCall: params.toolCall, options: params.options }, createdAt: Date.now(),
            } } }))).catch(() => { this.pending.delete(id); resolve({ outcome: { outcome: 'cancelled' } }); });
        });
    }
    private complete(id: string, status: 'canceled' | 'approved' | 'denied') {
        return this.session.updateAgentState(state => {
            const { [id]: request, ...requests } = state.requests ?? {};
            if (!request) return state;
            return { ...state, requests, completedRequests: { ...state.completedRequests, [id]: { ...request, status, completedAt: Date.now() } } };
        });
    }
    async cancelAll() {
        const pending = [...this.pending]; this.pending.clear();
        for (const [id, request] of pending) { request.resolve({ outcome: { outcome: 'cancelled' } }); await this.complete(id, 'canceled'); }
    }
}
