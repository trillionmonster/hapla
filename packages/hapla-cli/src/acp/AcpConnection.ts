import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';

export class AcpRpcError extends Error {
    constructor(public readonly code: number, message: string) { super(message); }
}

/** Newline-delimited JSON-RPC. Requests in each direction have independent ID spaces. */
export class AcpConnection {
    private child?: ChildProcessWithoutNullStreams;
    private nextId = 0;
    private buffer = '';
    private closed = false;
    private pending = new Map<number, { resolve: (value: any) => void; reject: (error: Error) => void; timer?: ReturnType<typeof setTimeout> }>();
    onNotification: (method: string, params: any) => void = () => {};
    onRequest: (method: string, params: any, id: string | number) => Promise<unknown> = async () => { throw new AcpRpcError(-32601, 'Method not supported'); };
    onClose: (error: Error) => void = () => {};

    start(command: string, args: string[], cwd: string, env: NodeJS.ProcessEnv = process.env) {
        if (this.child || this.closed) throw new Error('ACP connection cannot be restarted');
        this.child = spawn(command, args, { cwd, env, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
        this.child.stdout.setEncoding('utf8');
        this.child.stdout.on('data', (chunk: string) => this.receive(chunk));
        // Drain stderr without persisting native logs which can contain private input.
        this.child.stderr.resume();
        this.child.on('error', error => this.fail(error));
        this.child.on('exit', (code, signal) => this.fail(new Error(`Antigravity ACP exited (${signal ?? code})`)));
        this.child.stdin.on('error', error => this.fail(error));
    }

    request<T = any>(method: string, params: unknown, timeoutMs = 30_000): Promise<T> {
        const id = ++this.nextId;
        return new Promise((resolve, reject) => {
            const timer = timeoutMs > 0 ? setTimeout(() => {
                this.pending.delete(id);
                reject(new Error(`ACP ${method} timed out`));
            }, timeoutMs) : undefined;
            this.pending.set(id, { resolve, reject, timer });
            try { this.write({ jsonrpc: '2.0', id, method, params }); }
            catch (error) { this.pending.delete(id); if (timer) clearTimeout(timer); reject(error); }
        });
    }

    notify(method: string, params: unknown) { this.write({ jsonrpc: '2.0', method, params }); }

    private write(message: unknown) {
        if (this.closed || !this.child?.stdin.writable) throw new Error('ACP connection is closed');
        this.child.stdin.write(JSON.stringify(message) + '\n');
    }

    private receive(chunk: string) {
        this.buffer += chunk;
        // Bound a single frame, including a frame without a trailing newline.
        if (Buffer.byteLength(this.buffer) > 16 * 1024 * 1024) return this.fail(new Error('ACP frame exceeds 16 MiB'));
        let newline: number;
        while ((newline = this.buffer.indexOf('\n')) >= 0) {
            const line = this.buffer.slice(0, newline).trim(); this.buffer = this.buffer.slice(newline + 1);
            if (!line) continue;
            let message: any;
            try { message = JSON.parse(line); } catch { this.fail(new Error('Invalid ACP JSON frame')); return; }
            if (!message || message.jsonrpc !== '2.0') { this.fail(new Error('Invalid ACP JSON-RPC message')); return; }
            if (typeof message.method === 'string') {
                if (message.id !== undefined) {
                    void Promise.resolve().then(() => this.onRequest(message.method, message.params, message.id)).then(
                        result => { if (!this.closed) this.write({ jsonrpc: '2.0', id: message.id, result }); },
                        error => { if (!this.closed) this.write({ jsonrpc: '2.0', id: message.id, error: { code: error instanceof AcpRpcError ? error.code : -32603, message: error instanceof Error ? error.message : 'Client request failed' } }); },
                    ).catch(error => this.fail(error));
                } else {
                    try { this.onNotification(message.method, message.params); }
                    catch (error) { this.fail(error instanceof Error ? error : new Error('ACP notification failed')); }
                }
                continue;
            }
            const pending = this.pending.get(message.id);
            if (!pending) continue;
            this.pending.delete(message.id); if (pending.timer) clearTimeout(pending.timer);
            if (message.error) pending.reject(new AcpRpcError(message.error.code, String(message.error.message)));
            else if ('result' in message) pending.resolve(message.result);
            else pending.reject(new Error('ACP response has no result'));
        }
    }

    private fail(error: Error) {
        if (this.closed) return;
        this.closed = true;
        for (const pending of this.pending.values()) { if (pending.timer) clearTimeout(pending.timer); pending.reject(error); }
        this.pending.clear();
        this.child?.kill('SIGTERM');
        this.onClose(error);
    }

    close() {
        const child = this.child;
        this.fail(new Error('ACP connection closed'));
        if (child && child.exitCode === null) {
            const timer = setTimeout(() => { if (child.exitCode === null) child.kill('SIGKILL'); }, 2000);
            timer.unref(); child.once('exit', () => clearTimeout(timer));
        }
    }
}
