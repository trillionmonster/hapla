import { describe, expect, it } from 'vitest';
import { codexThreadOperationRequestSchema } from './codexInteraction';

describe('native thread operation requests', () => {
    const request = { id: '68042397-4c26-4d40-b4e1-7d0bf4aa1580', epoch: 'runtime', threadId: 'thread', action: { operation: 'compact' } };
    it('requires an exact runtime and rejects unknown executable operations', () => {
        expect(codexThreadOperationRequestSchema.safeParse(request).success).toBe(true);
        expect(codexThreadOperationRequestSchema.safeParse({ ...request, epoch: '' }).success).toBe(false);
        expect(codexThreadOperationRequestSchema.safeParse({ ...request, action: { operation: 'shell', command: 'anything' } }).success).toBe(false);
    });
    it('rejects empty review targets and preserves explicit commit labels', () => {
        const action = { operation: 'review', target: { type: 'baseBranch', branch: ' ' } };
        expect(codexThreadOperationRequestSchema.safeParse({ ...request, action }).success).toBe(false);
        expect(codexThreadOperationRequestSchema.parse({ ...request, action: { operation: 'review', target: { type: 'commit', sha: 'HEAD' } } }).action)
            .toEqual({ operation: 'review', target: { type: 'commit', sha: 'HEAD', title: null } });
    });
});
