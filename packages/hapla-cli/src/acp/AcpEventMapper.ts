import { randomUUID } from 'node:crypto';
import { createEnvelope, type SessionEnvelope, type SessionEvent } from '@hapla/wire';

const MAX_OUTPUT = 64_000;
function capNativeValue(value: unknown): unknown {
    const serialized = JSON.stringify(value);
    return serialized && serialized.length > MAX_OUTPUT ? { preview: serialized.slice(0, MAX_OUTPUT), truncated: true } : value;
}
export function acpToolOutput(content: any[] | null | undefined): string {
    return (content ?? []).map(row => {
        if (row.type === 'content') return row.content?.text ?? (row.content?.uri ? `[${row.content.name ?? 'Resource'}](${row.content.uri})` : `[${row.content?.type ?? 'Content'}]`);
        if (row.type === 'diff') return `${row.path}\n--- before\n${row.oldText ?? ''}\n+++ after\n${row.newText ?? ''}`;
        if (row.type === 'terminal') return `Terminal: ${row.terminalId}`;
        return '';
    }).join('\n');
}

/** Native streamed chunks become ephemeral snapshots plus one durable message per segment. */
export class AcpEventMapper {
    turn?: string;
    private text?: { id: string; text: string; thinking: boolean; messageId?: string };
    private tools = new Map<string, any>();
    private ended = new Set<string>();
    constructor(private emit: (envelope: SessionEnvelope) => void, private stream: (value: { id: string; turnId: string; text: string; kind?: 'text' | 'reasoning-summary' | 'tool-output'; callId?: string }) => void) {}
    private event(ev: SessionEvent, id?: string) { this.emit(createEnvelope('agent', ev, { turn: this.turn, ...(id ? { id } : {}) })); }
    begin() { this.turn = randomUUID(); this.tools.clear(); this.ended.clear(); this.event({ t: 'turn-start' }); }
    flush() {
        if (!this.text) return;
        this.event({ t: 'text', text: this.text.text, ...(this.text.thinking ? { thinking: true } : {}) }, this.text.id);
        this.text = undefined;
    }
    update(update: any) {
        if (update.sessionUpdate === 'agent_message_chunk' || update.sessionUpdate === 'agent_thought_chunk') {
            if (update.content?.type !== 'text') {
                this.flush();
                this.event({ t: 'service', text: `Antigravity returned ${update.content?.type ?? 'unknown'} content` });
                return;
            }
            const thinking = update.sessionUpdate === 'agent_thought_chunk';
            if (this.text && (this.text.thinking !== thinking || this.text.messageId !== update.messageId)) this.flush();
            this.text ??= { id: randomUUID(), text: '', thinking, messageId: update.messageId };
            this.text.text += update.content.text;
            if (this.text.text.length >= MAX_OUTPUT) { this.flush(); return; }
            if (this.turn) this.stream({ id: this.text.id, turnId: this.turn, text: this.text.text, kind: thinking ? 'reasoning-summary' : 'text' });
        } else if (update.sessionUpdate === 'tool_call' || update.sessionUpdate === 'tool_call_update') {
            this.flush();
            if (typeof update.toolCallId !== 'string') return;
            const call = update.toolCallId;
            const previous = this.tools.get(call);
            const tool = { ...previous, ...update };
            this.tools.set(call, tool);
            if (!previous) this.event({ t: 'tool-call-start', call, name: 'AcpTool', title: tool.title ?? 'Antigravity tool', description: tool.title ?? '', args: { title: tool.title, kind: tool.kind, input: capNativeValue(tool.rawInput), locations: tool.locations } });
            const output = acpToolOutput(tool.content) || (typeof tool.rawOutput === 'string' ? tool.rawOutput : tool.rawOutput == null ? '' : JSON.stringify(tool.rawOutput));
            if (this.turn && output) this.stream({ id: `acp-tool-${call}`, turnId: this.turn, kind: 'tool-output', callId: call, text: output.slice(0, MAX_OUTPUT) });
            if (['completed', 'failed'].includes(tool.status) && !this.ended.has(call)) {
                this.ended.add(call);
                this.event({ t: 'tool-call-end', call, stdout: output.slice(0, MAX_OUTPUT), outputTruncated: output.length > MAX_OUTPUT, isError: tool.status === 'failed', result: { kind: tool.kind, locations: tool.locations, output: capNativeValue(tool.rawOutput) } });
            }
        } else if (update.sessionUpdate === 'plan' || update.sessionUpdate === 'plan_update') {
            this.flush();
            const plan = update.plan ?? update;
            const text = plan.type === 'markdown' ? plan.content : (plan.entries ?? []).map((row: any) => `${row.status === 'completed' ? '[x]' : row.status === 'in_progress' ? '[…]' : '[ ]'} ${row.content}`).join('\n');
            this.event({ t: 'service', text: `Antigravity plan${plan.planId ? ` (${plan.planId})` : ''}\n${text}` });
        } else if (update.sessionUpdate === 'plan_removed') {
            this.event({ t: 'service', text: `Antigravity removed plan ${update.planId}` });
        }
    }
    end(status: 'completed' | 'failed' | 'cancelled') {
        this.flush();
        for (const [call] of this.tools) if (!this.ended.has(call)) this.event({ t: 'tool-call-end', call, isError: true, stderr: status === 'cancelled' ? 'Cancelled' : 'Agent ended before reporting a tool result' });
        this.tools.clear(); this.ended.clear();
        this.event({ t: 'turn-end', status }); this.turn = undefined;
    }
    service(text: string) { this.flush(); this.event({ t: 'service', text }); }
}
