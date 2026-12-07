import { describe, expect, it } from 'vitest';
import { AcpEventMapper } from './AcpEventMapper';
import type { SessionEnvelope } from '@hapla/wire';
describe('ACP event mapping', () => {
    it('streams text, flushes reasoning separately, merges tool patches and keeps diffs', () => {
        const events: SessionEnvelope[] = []; const streams: any[] = [];
        const mapper = new AcpEventMapper(event => events.push(event), value => streams.push(value)); mapper.begin();
        mapper.update({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'one ' } });
        mapper.update({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'two' } });
        mapper.update({ sessionUpdate: 'agent_thought_chunk', content: { type: 'text', text: 'visible reasoning' } });
        mapper.update({ sessionUpdate: 'tool_call', toolCallId: 'call', title: 'Edit', kind: 'edit', status: 'pending' });
        mapper.update({ sessionUpdate: 'tool_call_update', toolCallId: 'call', content: [{ type: 'diff', path: '/work/a', oldText: 'before', newText: 'after' }] });
        mapper.update({ sessionUpdate: 'tool_call_update', toolCallId: 'call', status: 'completed' }); mapper.end('completed');
        expect(events.filter(row => row.ev.t === 'text').map(row => row.ev)).toEqual([{ t: 'text', text: 'one two' }, { t: 'text', text: 'visible reasoning', thinking: true }]);
        expect(streams[1].text).toBe('one two');
        const result = events.find(row => row.ev.t === 'tool-call-end')!.ev as any;
        expect(result.stdout).toContain('before'); expect(result.stdout).toContain('after');
        expect(events.filter(row => row.ev.t === 'tool-call-start')).toHaveLength(1);
    });
    it('closes unfinished tools on cancellation and caps output', () => {
        const events: SessionEnvelope[] = []; const mapper = new AcpEventMapper(event => events.push(event), () => {}); mapper.begin();
        mapper.update({ sessionUpdate: 'tool_call', toolCallId: 'done', title: 'Read', content: [{ type: 'content', content: { type: 'text', text: 'x'.repeat(100000) } }], status: 'completed' });
        mapper.update({ sessionUpdate: 'tool_call', toolCallId: 'pending', title: 'Run', status: 'in_progress' }); mapper.end('cancelled');
        expect(events.filter(row => row.ev.t === 'tool-call-end').map(row => row.ev)).toMatchObject([{ outputTruncated: true }, { call: 'pending', isError: true, stderr: 'Cancelled' }]);
    });
});
