import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import type { AcpSessionState, CodexSideChat } from '@hapla/wire';
import { AcpAgent } from './AcpAgent';

type Chat = CodexSideChat & { pendingRequestId?: string };
export type AcpSideRequest = { id: string; chatId?: string; text: string; images?: Array<{ url: string; mediaType: string }> };

/** A native fork and process per side chat; main-session updates never enter it. */
export class AcpSideChats {
    private chats: Chat[] = [];
    private clients = new Map<string, AcpAgent>();
    private requests = new Map<string, Promise<{ id: string }>>();
    private active = new Map<string, Promise<void>>();
    private preparing = new Set<string>();
    private cancelledPreparations = new Set<string>();
    private closed = false;
    private timer?: ReturnType<typeof setTimeout>;
    constructor(private options: {
        file: string; source: AcpAgent;
        open: { command: string; args: string[]; cwd: string; mcpServers: unknown[] };
        context: () => string;
        images: (images: NonNullable<AcpSideRequest['images']>) => Promise<unknown[]>;
        changed: (chats: CodexSideChat[]) => void;
        createAgent?: () => AcpAgent;
    }) {
        try {
            this.chats = JSON.parse(readFileSync(options.file, 'utf8')).map((chat: Chat) => ({ ...chat, status: ['running', 'stopping'].includes(chat.status) ? 'interrupted' : chat.status }));
        } catch (error: any) { if (error.code !== 'ENOENT') throw error; }
        options.changed(this.snapshot());
    }
    snapshot(): CodexSideChat[] { return this.chats.map(({ pendingRequestId, ...chat }) => ({ ...chat, messages: chat.messages.map(message => ({ ...message })) })); }
    private publish(immediate = false) {
        if (!immediate) {
            if (!this.timer) this.timer = setTimeout(() => { this.timer = undefined; this.publish(true); }, 80);
            return;
        }
        if (this.timer) { clearTimeout(this.timer); this.timer = undefined; }
        mkdirSync(dirname(this.options.file), { recursive: true, mode: 0o700 });
        const temp = this.options.file + '.tmp';
        writeFileSync(temp, JSON.stringify(this.chats), { mode: 0o600 }); renameSync(temp, this.options.file);
        this.options.changed(this.snapshot());
    }
    submit(request: AcpSideRequest): Promise<{ id: string }> {
        if (this.closed) return Promise.reject(new Error('旁聊正在关闭'));
        if ((this.options.source.state.capabilities as any).sessionCapabilities?.fork == null) return Promise.reject(new Error('此原生 Agent 尚未提供会话分支能力'));
        const previous = this.requests.get(request.id); if (previous) return previous;
        const accepted = this.chats.find(chat => chat.messages.some(message => message.id === request.id));
        if (accepted) return Promise.resolve({ id: accepted.id });
        const operation = this.begin(request);
        this.requests.set(request.id, operation);
        void operation.catch(() => this.requests.delete(request.id));
        return operation;
    }
    private async begin(request: AcpSideRequest) {
        let chat = request.chatId ? this.chats.find(chat => chat.id === request.chatId) : this.chats.find(chat => chat.pendingRequestId === request.id);
        if (request.chatId && !chat) throw new Error('旁聊不存在');
        if (chat && (this.active.has(chat.id) || this.preparing.has(chat.id))) throw new Error('请等待旁问完成，或停止这条旁问');
        if (!chat) {
            if (this.chats.length >= 20) throw new Error('请先关闭一个旁聊，再创建新的旁聊');
            chat = { id: randomUUID(), title: request.text.trim().slice(0, 60), status: 'idle', messages: [], pendingRequestId: request.id };
            this.chats.push(chat);
        }
        const current = chat;
        this.preparing.add(current.id); current.status = 'running'; current.error = undefined; this.publish(true);
        let client = this.clients.get(current.id);
        try {
            const imageBlocks = await this.options.images(request.images ?? []);
            if (!client) {
                client = this.options.createAgent?.() ?? new AcpAgent(); this.clients.set(current.id, client);
                client.onPermission = async params => {
                    const reject = params.options?.find((option: any) => option.kind === 'reject_once') ?? params.options?.find((option: any) => option.kind === 'reject_always');
                    return reject ? { outcome: { outcome: 'selected', optionId: reject.optionId } } : { outcome: { outcome: 'cancelled' } };
                };
                client.onElicitation = async () => ({ action: 'cancel' });
                if (!current.threadId) {
                    current.threadId = await this.options.source.fork(this.options.open.cwd, this.options.open.mcpServers);
                    this.publish(true);
                }
                const restored: AcpSessionState = structuredClone(this.options.source.state);
                restored.sessionId = current.threadId;
                await client.open({ ...this.options.open, resumeId: current.threadId, restored });
            }
            if (this.closed || this.cancelledPreparations.has(current.id)) throw new Error('旁问已停止，输入已保留');
            current.messages.push({ id: request.id, role: 'user', text: request.text }); delete current.pendingRequestId;
            const answerId = 'answer:' + request.id;
            client.onUpdate = update => {
                if (this.closed) return;
                if (update.sessionUpdate !== 'agent_message_chunk' || update.content?.type !== 'text') return;
                let answer = current.messages.find(message => message.id === answerId);
                if (!answer) { answer = { id: answerId, role: 'assistant', text: '' }; current.messages.push(answer); }
                answer.text = (answer.text + update.content.text).slice(-128 * 1024); this.publish();
            };
            const context = this.options.context();
            const prompt = [{ type: 'text', text: 'Answer an independent side question. Use the forked conversation only as reference; do not continue the main task. Use read-only tools only. Do not change files, run mutating commands, or modify external state. Requests needing approval are declined.\n' + (context ? '<unfinished_main_turn_reference>\n' + context.slice(-64 * 1024) + '\n</unfinished_main_turn_reference>\n' : '') + '<side_question>\n' + request.text + '\n</side_question>' }, ...imageBlocks];
            const agent = client;
            const operation = Promise.resolve().then(() => agent.prompt(prompt)).then(result => {
                current.status = result.stopReason === 'cancelled' || current.status === 'stopping' ? 'interrupted' : result.stopReason === 'end_turn' ? 'idle' : 'failed';
                if (current.status === 'failed') current.error = 'Antigravity stopped: ' + result.stopReason;
            }).catch(error => {
                current.status = current.status === 'stopping' || this.closed ? 'interrupted' : 'failed';
                if (current.status === 'failed') current.error = error instanceof Error ? error.message : String(error);
                this.clients.delete(current.id); void agent.close();
            }).finally(() => { this.active.delete(current.id); this.publish(true); });
            this.active.set(current.id, operation); this.publish(true);
            return { id: current.id };
        } catch (error) {
            current.status = this.closed || this.cancelledPreparations.has(current.id) ? 'interrupted' : 'failed'; current.error = error instanceof Error ? error.message : String(error);
            this.clients.delete(current.id); await client?.close(); this.publish(true); throw error;
        } finally { this.preparing.delete(current.id); this.cancelledPreparations.delete(current.id); }
    }
    async stop(id: string) {
        const chat = this.chats.find(chat => chat.id === id); if (!chat) throw new Error('旁聊不存在');
        chat.status = 'stopping'; this.publish(true);
        const agent = this.clients.get(id);
        if (this.preparing.has(id)) { this.cancelledPreparations.add(id); await agent?.close(); }
        try { agent?.cancel(); } catch { /* A disconnected process is already stopped. */ }
        const timer = setTimeout(() => { void agent?.close(); }, 10_000);
        try { await this.active.get(id); }
        finally { clearTimeout(timer); }
        chat.status = 'interrupted'; this.publish(true);
    }
    async remove(id: string) {
        if (this.preparing.has(id)) throw new Error('旁聊正在初始化，请稍候重试');
        await this.stop(id); await this.clients.get(id)?.close(); this.clients.delete(id);
        this.chats = this.chats.filter(chat => chat.id !== id); this.publish(true);
    }
    async close() {
        if (this.closed) return;
        this.closed = true;
        for (const chat of this.chats) if (chat.status === 'running') chat.status = 'stopping';
        await Promise.allSettled([...this.clients.values()].map(agent => agent.close()));
        await Promise.allSettled([...this.requests.values()]);
        await Promise.allSettled([...this.active.values()]);
        for (const chat of this.chats) if (chat.status === 'stopping') chat.status = 'interrupted';
        this.publish(true);
    }
}
