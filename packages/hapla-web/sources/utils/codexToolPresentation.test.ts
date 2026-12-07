import { describe, expect, it } from 'vitest';
import { codexAgentStatus, codexToolPresentation } from './codexToolPresentation';
import type { ToolCall } from '@/sync/typesMessage';
const tool = (input: unknown, result?: unknown): ToolCall => ({ name: 'CodexCollabAgentToolCall', input, result,
    state: 'completed', description: null, createdAt: 1, startedAt: 1, completedAt: 2 });

describe('Codex progress presentation', () => {
    it('keeps the actual agent state independent of the completed spawn call', () => {
        const presentation = codexToolPresentation(tool({ tool: 'spawnAgent', prompt: 'Inspect changes' }, {
            status: 'completed', receiverThreadIds: ['child'], agentsStates: { child: { status: 'running', message: null } },
        }));
        expect(presentation.operation).toBe('分配任务');
        expect(presentation.agents).toEqual([{ id: 'child', label: 'child', status: '执行中', failed: false, message: '' }]);
    });
    it('shows failures, new statuses and results without claiming success', () => {
        expect(codexToolPresentation(tool({}, { agentsStates: { child: { status: 'errored', message: 'Tool failed' } } })).agents[0])
            .toMatchObject({ status: '执行失败', failed: true, message: 'Tool failed' });
        expect(codexAgentStatus('newFutureStatus')).toBe('newFutureStatus');
        expect(codexAgentStatus(undefined)).toBe('状态待更新');
    });
    it('takes the newest complete plan rather than the first input snapshot', () => {
        expect(codexToolPresentation(tool({ plan: [{ step: 'Old', status: 'pending' }] }, {
            plan: [{ step: 'New', status: 'completed' }], explanation: 'Revised',
        })).plan).toEqual([{ text: 'New', status: 'completed' }]);
    });
    it('accepts only safe web sources and tolerates opaque future search results', () => {
        expect(codexToolPresentation(tool({}, { results: [null, 'unknown', { url: 'javascript:alert(1)' },
            { url: 'https://user:secret@example.com' }, { url: 'https://example.com/docs', title: 'Docs', snippet: 'Reference' }] })).sources)
            .toEqual([{ url: 'https://example.com/docs', title: 'Docs', snippet: 'Reference' }]);
    });
});
