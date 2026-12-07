import { randomUUID } from 'node:crypto';
import { Ajv, type ValidateFunction } from 'ajv';
import addFormats from 'ajv-formats';
import { ElicitRequestFormParamsSchema } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import type { ApiSessionClient } from '@/api/apiSession';

export class AcpElicitation {
    private pending = new Map<string, { resolve: (value: unknown) => void; validate: ValidateFunction }>();
    private validator = new Ajv({ strict: false, allErrors: true });
    constructor(private session: ApiSessionClient) {
        addFormats(this.validator);
        session.rpcHandlerManager.registerHandler('acp-elicitation', async (raw: unknown) => {
            const data = z.object({ id: z.string(), action: z.enum(['accept', 'decline', 'cancel']), content: z.record(z.string(), z.unknown()).optional() }).strict().parse(raw);
            const request = this.pending.get(data.id);
            if (!request) throw new Error('This Antigravity question is no longer pending');
            if (data.action === 'accept' && !request.validate(data.content)) throw new Error(`Invalid form: ${this.validator.errorsText(request.validate.errors)}`);
            this.pending.delete(data.id);
            request.resolve({ action: data.action, ...(data.action === 'accept' ? { content: data.content } : {}) });
            this.complete(data.id, data.action === 'accept' ? 'approved' : data.action === 'decline' ? 'denied' : 'canceled');
            return { success: true };
        });
    }
    request(raw: unknown) {
        const input = ElicitRequestFormParamsSchema.parse(raw);
        const validate = this.validator.compile({ ...input.requestedSchema, additionalProperties: false });
        const id = `acp-form-${randomUUID()}`;
        return new Promise(resolve => {
            this.pending.set(id, { resolve, validate });
            this.session.updateAgentState(state => ({ ...state, requests: { ...state.requests, [id]: {
                tool: 'AcpElicitation', arguments: { title: input.message, schema: input.requestedSchema }, createdAt: Date.now(),
            } } }));
        });
    }
    private complete(id: string, status: 'approved' | 'denied' | 'canceled') {
        this.session.updateAgentState(state => {
            const { [id]: request, ...requests } = state.requests ?? {};
            if (!request) return state;
            return { ...state, requests, completedRequests: { ...state.completedRequests, [id]: { ...request, status, completedAt: Date.now() } } };
        });
    }
    cancelAll() {
        const pending = [...this.pending]; this.pending.clear();
        for (const [id, request] of pending) { request.resolve({ action: 'cancel' }); this.complete(id, 'canceled'); }
    }
}
