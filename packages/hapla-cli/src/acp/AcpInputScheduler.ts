import { AgentInputQueue, type PendingAgentInput } from '@/utils/AgentInputQueue';
import type { CodexInputState } from '@hapla/wire';

/** Native cancellation is a barrier, not permission to start a second turn. */
export class AcpInputScheduler<T> {
    readonly queue: AgentInputQueue<T>;
    private active = new Set<Promise<void>>();
    private controllers = new Map<Promise<void>, AbortController>();
    private steering = new Set<string>();
    private barrier = 0;
    private closed = false;
    private interruptWork = Promise.resolve();
    constructor(private options: {
        file: string;
        run: (input: T, text: string, signal: AbortSignal) => Promise<'completed' | 'cancelled'>;
        cancel: () => Promise<void>;
        changed: (state: CodexInputState) => void;
    }) {
        this.queue = new AgentInputQueue<T>(() => '', options.file, () => this.changed());
        this.changed();
    }
    snapshot(): CodexInputState {
        const state = this.queue.snapshot();
        return { ...state, items: state.items.filter(item => !this.steering.has(item.id)).map(({ id, message, revision, createdAt, error, recoveryRequired }) => ({ id, message, revision, createdAt, error, recoveryRequired })) };
    }
    private changed() { this.options.changed(this.snapshot()); queueMicrotask(() => this.pump()); }
    private pump() {
        if (this.closed || this.barrier || this.active.size) return;
        const next = this.queue.takeReady();
        if (next) this.start(next);
    }
    private start(item: Pick<PendingAgentInput<T>, 'id' | 'message' | 'mode'>) {
        const controller = new AbortController();
        const work = Promise.resolve().then(() => controller.signal.aborted ? 'cancelled' as const : this.options.run(item.mode, item.message, controller.signal)).then(
            status => this.queue.acknowledge(item.id, status === 'cancelled' ? 'interrupted' : 'completed'),
            error => this.queue.fail(item.id, error instanceof Error ? error.message : '提交失败，请重试', error?.recoveryRequired === true),
        ).finally(() => { this.active.delete(work); this.controllers.delete(work); this.steering.delete(item.id); this.changed(); });
        this.active.add(work); this.controllers.set(work, controller);
    }
    submit(id: string, text: string, value: T, mode: 'queue' | 'steer' | 'replace') {
        if (this.closed) throw new Error('Antigravity is closing');
        if (this.queue.has(id)) return;
        if (mode === 'replace') {
            this.queue.pushMultimodal([{ type: 'text', text }], value, id, true);
            this.interrupt(id);
        } else if (mode === 'steer' && this.active.size && !this.barrier) {
            this.steering.add(id);
            this.queue.pushMultimodal([{ type: 'text', text }], value, id, true);
            this.start({ id, message: text, mode: value });
        } else {
            this.queue.push(text, value, id);
            if (mode === 'steer' && !this.active.size && !this.barrier) this.queue.start(id);
        }
    }
    /** Queue injection and replacement both preserve older queued/paused input. */
    inject(id: string, revision: number) {
        this.queue.get(id, revision); this.queue.hold(id); this.interrupt(id);
    }
    private interrupt(id: string) {
        this.barrier++;
        this.interruptWork = this.interruptWork.then(async () => {
            try {
                for (const controller of this.controllers.values()) controller.abort();
                await this.options.cancel();
                await Promise.allSettled([...this.active]);
                if (this.closed) throw new Error('运行时已关闭，消息已保留，请恢复后重试');
                this.queue.release(id); this.queue.start(id);
            } catch (error) { this.queue.fail(id, error instanceof Error ? error.message : '停止失败，请重试'); }
            finally { this.barrier--; this.changed(); }
        });
    }
    async cancel(pausePending = true) {
        if (pausePending) this.queue.pause();
        this.barrier++;
        try { for (const controller of this.controllers.values()) controller.abort(); await this.options.cancel(); await Promise.allSettled([...this.active]); }
        finally { this.barrier--; this.changed(); }
    }
    async close() {
        this.closed = true; this.queue.close();
        for (const controller of this.controllers.values()) controller.abort();
        await Promise.allSettled([...this.active, this.interruptWork]);
    }
}
