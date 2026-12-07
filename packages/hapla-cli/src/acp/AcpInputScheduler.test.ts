import { afterEach, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { AcpInputScheduler } from './AcpInputScheduler';
const resources: Array<{ queue: AcpInputScheduler<string>; resolve: Map<string, (status: 'completed' | 'cancelled') => void>; dir: string }> = [];
function setup(file?: string) {
    const dir = mkdtempSync(join(tmpdir(), 'acp-delivery-'));
    const resolve = new Map<string, (status: 'completed' | 'cancelled') => void>();
    const events: string[] = []; const cancel = vi.fn(async () => { events.push('cancel'); });
    const queue = new AcpInputScheduler<string>({ file: file ?? join(dir, 'inputs.json'), changed: () => {}, cancel,
        run: async (_mode, text) => { events.push(text); return new Promise<'completed' | 'cancelled'>(done => resolve.set(text, done)); } });
    resources.push({ queue, resolve, dir }); return { queue, resolve, events, cancel, file: file ?? join(dir, 'inputs.json') };
}
afterEach(async () => { for (const r of resources.splice(0)) { for (const resolve of r.resolve.values()) resolve('cancelled'); await r.queue.close(); rmSync(r.dir, { recursive: true, force: true }); } });
it('waits for native terminal cancellation before replacement, ahead of older queued input', async () => {
    const { queue, resolve, events } = setup();
    queue.submit('a', 'A', '', 'queue'); await vi.waitFor(() => expect(events).toEqual(['A']));
    queue.submit('b', 'B', '', 'queue'); queue.submit('r', 'R', '', 'replace');
    await vi.waitFor(() => expect(events).toEqual(['A', 'cancel']));
    expect(queue.snapshot().items.map(item => item.id)).toEqual(['b', 'r']);
    resolve.get('A')!('cancelled'); await vi.waitFor(() => expect(events).toEqual(['A', 'cancel', 'R']));
    resolve.get('R')!('completed'); await vi.waitFor(() => expect(events).toEqual(['A', 'cancel', 'R', 'B']));
});
it('waits for all concurrent steering prompts and does not duplicate a replacement on retry', async () => {
    const { queue, resolve, events, cancel } = setup();
    queue.submit('a', 'A', '', 'queue'); await vi.waitFor(() => expect(events).toContain('A'));
    queue.submit('s', 'S', '', 'steer'); await vi.waitFor(() => expect(events).toContain('S'));
    queue.submit('r', 'R', '', 'replace'); queue.submit('r', 'R', '', 'replace');
    await vi.waitFor(() => expect(cancel).toHaveBeenCalledTimes(1));
    resolve.get('A')!('cancelled'); await new Promise(r => setTimeout(r, 10)); expect(events).not.toContain('R');
    resolve.get('S')!('cancelled'); await vi.waitFor(() => expect(events.filter(x => x === 'R')).toHaveLength(1));
});
it('injects one selected input without resuming an older paused queue', async () => {
    const { queue, resolve, events } = setup();
    queue.queue.pause(); queue.submit('a', 'A', '', 'queue'); queue.submit('b', 'B', '', 'queue');
    queue.inject('b', 0); await vi.waitFor(() => expect(events).toContain('B'));
    resolve.get('B')!('completed'); await vi.waitFor(() => expect(queue.snapshot().receipts?.some(r => r.id === 'b' && r.status === 'completed')).toBe(true));
    expect(events).not.toContain('A'); expect(queue.snapshot().paused).toBe(true); expect(queue.snapshot().items[0].id).toBe('a');
});
it('explicit stop pauses pending input instead of starting it after cancellation', async () => {
    const { queue, resolve, events } = setup();
    queue.submit('a', 'A', '', 'queue'); await vi.waitFor(() => expect(events).toContain('A'));
    queue.submit('b', 'B', '', 'queue');
    const stopped = queue.cancel();
    resolve.get('A')!('cancelled'); await stopped;
    expect(queue.snapshot().paused).toBe(true); expect(events).not.toContain('B');
    queue.submit('c', 'C', '', 'steer'); await vi.waitFor(() => expect(events).toContain('C'));
    resolve.get('C')!('completed');
    await vi.waitFor(() => expect(queue.snapshot().receipts?.some(r => r.id === 'c' && r.status === 'completed')).toBe(true));
    expect(queue.snapshot().paused).toBe(true); expect(events).not.toContain('B');
    queue.queue.start(); await vi.waitFor(() => expect(events).toContain('B'));
});
it('restores active main and steering input as unknown delivery and requires per-message confirmation', async () => {
    const first = setup(); first.queue.submit('a', 'A', '', 'queue'); await vi.waitFor(() => expect(first.events).toContain('A'));
    first.queue.submit('s', 'S', '', 'steer'); await vi.waitFor(() => expect(first.events).toContain('S'));
    const next = setup(first.file); expect(next.queue.snapshot().items.every(item => item.recoveryRequired)).toBe(true);
    next.queue.queue.start(); await new Promise(r => setTimeout(r, 10)); expect(next.events).toEqual([]);
    next.queue.inject('s', 0); await vi.waitFor(() => expect(next.events).toContain('S'));
    expect(next.events).not.toContain('A');
});

it('does not replay a prompt with unknown delivery when resuming the ordinary queue', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'acp-delivery-'));
    const events: string[] = [];
    let first = true;
    const queue = new AcpInputScheduler<string>({ file: join(dir, 'inputs.json'), changed: () => {}, cancel: async () => {},
        run: async (_mode, text) => {
            events.push(text);
            if (first) { first = false; throw Object.assign(new Error('connection closed'), { recoveryRequired: true }); }
            return 'completed';
        },
    });
    resources.push({ queue, resolve: new Map(), dir });
    queue.submit('a', 'A', '', 'queue');
    await vi.waitFor(() => expect(queue.snapshot().items[0]?.recoveryRequired).toBe(true));
    queue.submit('b', 'B', '', 'queue'); queue.queue.start();
    await vi.waitFor(() => expect(events).toEqual(['A', 'B']));
    expect(queue.snapshot().items.map(item => item.id)).toEqual(['a']);
    queue.inject('a', 0); await vi.waitFor(() => expect(events).toEqual(['A', 'B', 'A']));
});
