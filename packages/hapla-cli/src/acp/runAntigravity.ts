import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { z } from 'zod';
import { ApiClient } from '@/api/api';
import type { Credentials } from '@/persistence';
import { readSettings } from '@/persistence';
import { createSessionMetadata } from '@/utils/createSessionMetadata';
import { prepareRuntimeLaunch } from '@/resume/runtimeLaunchSpec';
import { notifyDaemonSessionStarted } from '@/daemon/controlClient';
import { startHaplaServer } from '@/claude/utils/startHaplaServer';
import { projectPath } from '@/projectPath';
import { getCodexInputItemsAsync, getUserMessageImages, getUserMessageText } from '@/utils/userMessageContent';
import { configuration } from '@/configuration';
import { logger } from '@/ui/logger';
import { AcpAgent } from './AcpAgent';
import { AcpEventMapper } from './AcpEventMapper';
import { AcpPermissions } from './AcpPermissions';
import { AcpElicitation } from './AcpElicitation';
import { AcpInputScheduler } from './AcpInputScheduler';
import { AcpSideChats } from './AcpSideChats';
import type { UserMessage } from '@/api/types';
import type { AcpSessionState } from '@hapla/wire';

import { antigravityExecutable } from './antigravityExecutable';
import { antigravityPermissionSetup } from './permissionMode';
export { antigravityExecutable } from './antigravityExecutable';

export async function runAntigravity(options: { credentials: Credentials; args: string[]; startedBy?: 'terminal' | 'daemon'; resumeId?: string }) {
    const executable = antigravityExecutable();
    try { execFileSync(executable, ['acp', '--help'], { stdio: 'pipe', timeout: 10_000 }); }
    catch { throw new Error('Antigravity ACP is unavailable. Install Antigravity CLI in this worker and check `agy acp --help`.'); }
    const settings = await readSettings();
    if (!settings.machineId) throw new Error('No Hapla machine ID. Sign in to Hapla in this worker first.');
    prepareRuntimeLaunch('antigravity', options.args);
    const api = await ApiClient.create(options.credentials);
    const { metadata, state } = createSessionMetadata({ flavor: 'antigravity', machineId: settings.machineId, startedBy: options.startedBy });
    const response = await api.getOrCreateSession({ tag: randomUUID(), metadata, state });
    if (!response) throw new Error('Hapla server is unavailable; retry once it is reachable.');
    const session = api.sessionSyncClient(response);
    const agent = new AcpAgent();
    const permissions = new AcpPermissions(session);
    const restored = process.env.HAPLA_RESUME_ACP_STATE ? JSON.parse(process.env.HAPLA_RESUME_ACP_STATE) as AcpSessionState : undefined;
    const permissionSetup = antigravityPermissionSetup(options.args, restored?.permissionMode);
    let permissionMode = permissionSetup.mode;
    await permissions.setMode(permissionMode);
    // Keep approval revocable within this session. The client answers native
    // permission requests with their real option IDs instead of a sticky bypass flag.
    const nativeArgs = permissionSetup.args;
    const elicitation = new AcpElicitation(session);
    const mapper = new AcpEventMapper(envelope => { void session.sendSessionProtocolMessage(envelope); }, stream => session.sendSessionStream(stream));
    const mcp = await startHaplaServer(session);
    let stopping = false;
    let busy = false;
    let activeCount = 0;
    let queuedCount = 0;
    let followupMode: 'queue' | 'steer' | 'replace' = 'queue';
    let scheduler: AcpInputScheduler<UserMessage> | undefined;
    let sideChats: AcpSideChats | undefined;
    let liveContext = '';
    const rootId = session.getMetadata()?.conversationRootSessionId ?? session.sessionId;
    let turnStatus: 'completed' | 'failed' | 'cancelled' = 'completed';
    let configurationWork = Promise.resolve();
    let cancelTimer: ReturnType<typeof setTimeout> | undefined;
    let cancelled = false;
    let resolveDone!: () => void;
    const done = new Promise<void>(resolve => { resolveDone = resolve; });
    const publish = async () => {
        await session.updateMetadata(current => ({ ...current, acp: structuredClone({ ...agent.state, busy, followupMode, queuedCount, permissionMode, inputCapabilities: { queue: true, replace: true, sideChats: (agent.state.capabilities as any).sessionCapabilities?.fork != null } }), slashCommands: agent.state.commands.map(row => row.name) }));
    };
    let metadataQueue = Promise.resolve();
    agent.onState = () => { metadataQueue = metadataQueue.then(publish).catch(error => logger.debug('[ACP] Metadata update failed', error)); };
    agent.onPermission = params => stopping || cancelled ? Promise.resolve({ outcome: { outcome: 'cancelled' } }) : permissions.request(params);
    agent.onElicitation = params => stopping || cancelled ? Promise.resolve({ action: 'cancel' }) : elicitation.request(params);
    agent.onUpdate = update => {
        if (update.sessionUpdate === 'session_info_update' && typeof update.title === 'string') void session.updateMetadata(current => ({ ...current, name: update.title }));
        else if (update.sessionUpdate === 'usage_update' && typeof update.used === 'number' && typeof update.size === 'number') void session.updateMetadata(current => ({ ...current, contextUsage: { usedTokens: update.used, contextWindow: update.size > 0 ? update.size : null } }));
        else {
            if (update.sessionUpdate === 'agent_message_chunk' && update.content?.type === 'text') liveContext = (liveContext + update.content.text).slice(-64 * 1024);
            mapper.update(update);
        }
    };
    const cancel = async () => {
        if (!busy) return;
        cancelled = true;
        // Resolve native approval requests as cancelled before waiting for prompt completion.
        await permissions.cancelAll();
        elicitation.cancelAll();
        agent.cancel();
        const cancelledTurn = mapper.turn;
        if (cancelTimer) clearTimeout(cancelTimer);
        cancelTimer = setTimeout(() => { if (busy && mapper.turn === cancelledTurn) agent.connection.close(); }, 10_000);
    };
    const stop = async () => {
        if (stopping) return;
        stopping = true;
        await (scheduler?.cancel(false) ?? cancel()).catch(() => {});
        resolveDone();
    };
    agent.onClose = error => {
        if (!stopping) { mapper.service(error.message); stopping = true; void permissions.cancelAll(); elicitation.cancelAll(); resolveDone(); }
    };
    session.rpcHandlerManager.registerHandler('abort', async () => { await (scheduler?.cancel() ?? cancel()); return { success: true }; });
    session.rpcHandlerManager.registerHandler('killSession', async () => { setTimeout(() => { void stop(); }, 0); return { success: true }; });
    session.rpcHandlerManager.registerHandler('acp-config', async raw => {
        const data = z.object({ id: z.string(), value: z.union([z.string(), z.boolean()]) }).strict().parse(raw);
        if (busy || queuedCount) throw new Error('Wait until Antigravity is idle before changing its configuration');
        const work = configurationWork.then(async () => { await agent.setConfig(data.id, data.value); await publish(); });
        configurationWork = work.catch(() => {});
        await work; return { success: true };
    });
    session.rpcHandlerManager.registerHandler('acp-mode', async raw => {
        const data = z.object({ modeId: z.string() }).strict().parse(raw);
        if (busy || queuedCount) throw new Error('Wait until Antigravity is idle before changing its mode');
        const work = configurationWork.then(async () => { await agent.setMode(data.modeId); await publish(); });
        configurationWork = work.catch(() => {});
        await work; return { success: true };
    });
    session.rpcHandlerManager.registerHandler('acp-followup-mode', async raw => {
        const data = z.object({ mode: z.enum(['queue', 'steer', 'replace']) }).strict().parse(raw);
        followupMode = data.mode; await publish(); return { success: true };
    });
    session.rpcHandlerManager.registerHandler('acp-permission-mode', async raw => {
        const data = z.object({ mode: z.enum(['default', 'yolo']) }).strict().parse(raw);
        if (stopping || (cancelled && busy)) throw new Error('Wait until Antigravity has finished stopping');
        await permissions.setMode(data.mode);
        permissionMode = data.mode;
        await publish(); return { success: true };
    });
    session.rpcHandlerManager.registerHandler('acp-sessions', async raw => {
        const data = z.object({ cursor: z.string().optional() }).strict().parse(raw ?? {});
        return agent.list(data.cursor);
    });
    const heartbeat = setInterval(() => session.keepAlive(busy, 'remote'), 2000);
    process.on('SIGINT', stop); process.on('SIGTERM', stop);
    try {
        followupMode = restored?.followupMode === 'steer' || restored?.followupMode === 'replace' ? restored.followupMode : 'queue';
        await agent.open({ command: executable, args: nativeArgs, cwd: process.cwd(), resumeId: options.resumeId ?? restored?.sessionId, restored,
            mcpServers: [{ name: 'hapla', command: process.execPath, args: [join(projectPath(), 'dist/codex/haplaMcpStdioBridge.mjs'), '--url', mcp.url], env: [] }],
        });
        await publish();
        await notifyDaemonSessionStarted(session.sessionId, session.getMetadata()!);
        session.keepAlive(false, 'remote');
        console.log(`Antigravity ready · ${configuration.webappUrl}/session/${session.sessionId}`);
        const run = async (message: UserMessage, text: string, signal: AbortSignal): Promise<'completed' | 'cancelled'> => {
            if (stopping) throw new Error('Antigravity has closed; input retained');
            if (signal.aborted) return 'cancelled';
            if (activeCount === 0) { cancelled = false; turnStatus = 'completed'; liveContext = text; mapper.begin(); } else liveContext = (liveContext + '\n' + text).slice(-64 * 1024);
            activeCount++; busy = true; agent.state.busy = true; void publish(); session.keepAlive(true, 'remote');
            let submitted = false;
            try {
                if (message.meta?.permissionMode && !['default', 'yolo'].includes(message.meta.permissionMode)) throw new Error('Antigravity supports Default approvals or YOLO. Change permissions in session settings.');
                // Native controls own their current values; generic default fields must not reset them on each send.
                if (message.meta?.model) await agent.setCategory('model', message.meta.model);
                if (message.meta?.effort) await agent.setCategory('thought_level', message.meta.effort);
                const prompt: unknown[] = [{ type: 'text', text }];
                if (getUserMessageImages(message).length) {
                    if (!(agent.state.capabilities as any).promptCapabilities?.image) throw new Error('This Antigravity version does not support image prompts');
                    const items = await getCodexInputItemsAsync(message, { serverUrl: configuration.serverUrl, token: options.credentials.token });
                    for (const item of items) if (item.type === 'image' && 'url' in item) {
                        const data = /^data:([^;,]+);base64,(.+)$/s.exec(item.url);
                        if (!data) throw new Error('Could not prepare image for ACP');
                        prompt.push({ type: 'image', mimeType: data[1], data: data[2] });
                    }
                }
                if (signal.aborted) return 'cancelled';
                submitted = true;
                const result = await agent.prompt(prompt);
                if (result.stopReason !== 'end_turn' && result.stopReason !== 'cancelled') mapper.service(`Antigravity stopped: ${result.stopReason}`);
                if (result.stopReason === 'cancelled' || cancelled) turnStatus = 'cancelled';
                else if (result.stopReason !== 'end_turn') throw new Error('Antigravity stopped: ' + result.stopReason);
                return cancelled || result.stopReason === 'cancelled' ? 'cancelled' : 'completed';
            } catch (error) {
                mapper.service(error instanceof Error ? error.message : String(error)); turnStatus = cancelled ? 'cancelled' : 'failed';
                if (cancelled) return 'cancelled';
                if (submitted && stopping) throw Object.assign(new Error('原生连接已断开，无法确认消息是否完成，请核对记录后逐条确认重发'), { recoveryRequired: true });
                throw error;
            } finally {
                activeCount--;
                if (activeCount === 0) {
                    mapper.end(cancelled ? 'cancelled' : turnStatus);
                    if (cancelTimer) clearTimeout(cancelTimer);
                    await permissions.cancelAll(); elicitation.cancelAll(); busy = false; agent.state.busy = false;
                    await publish(); session.keepAlive(false, 'remote'); session.sendSessionEvent({ type: 'ready' });
                }
            }
        };
        scheduler = new AcpInputScheduler<UserMessage>({
            file: join(configuration.haplaHomeDir, 'acp-inputs', rootId + '.json'),
            run: async (message, text, signal) => { await configurationWork; return run(message, text, signal); },
            cancel,
            changed: inputs => {
                queuedCount = inputs.items.filter(item => !item.recoveryRequired).length;
                void session.updateAgentState(state => ({ ...state, acpInputs: inputs })); void publish();
            },
        });
        sideChats = new AcpSideChats({
            file: join(configuration.haplaHomeDir, 'acp-sides', rootId + '.json'), source: agent,
            open: { command: executable, args: nativeArgs, cwd: process.cwd(), mcpServers: [] },
            context: () => busy ? liveContext : '',
            images: async images => {
                if (!images.length) return [];
                if (!(agent.state.capabilities as any).promptCapabilities?.image) throw new Error('This Antigravity version does not support image prompts');
                const message: UserMessage = { role: 'user', content: { type: 'multimodal', parts: images.map(image => ({ type: 'image', source: { type: 'url', url: image.url, media_type: image.mediaType } })) } };
                const blocks = await getCodexInputItemsAsync(message, { serverUrl: configuration.serverUrl, token: options.credentials.token });
                return blocks.filter(item => item.type === 'image' && 'url' in item).map(item => {
                    const data = /^data:([^;,]+);base64,(.+)$/s.exec((item as { url: string }).url);
                    if (!data) throw new Error('Could not prepare side-question image');
                    return { type: 'image', mimeType: data[1], data: data[2] };
                });
            },
            changed: chats => { void session.updateAgentState(state => ({ ...state, acpSideChats: chats })); },
        });
        session.rpcHandlerManager.registerHandler('acp-side-send', async raw => {
            const request = z.object({ id: z.string().uuid(), chatId: z.string().optional(), text: z.string().trim().min(1).max(128 * 1024), images: z.array(z.object({ url: z.string(), mediaType: z.string() })).max(8).optional() }).strict().parse(raw);
            return sideChats!.submit(request);
        });
        session.rpcHandlerManager.registerHandler('acp-side-action', async raw => {
            const request = z.object({ action: z.enum(['stop', 'remove']), id: z.string() }).strict().parse(raw);
            await sideChats![request.action](request.id); return { success: true };
        });
        session.rpcHandlerManager.registerHandler('acp-queue', async raw => {
            const request = z.discriminatedUnion('action', [
                z.object({ action: z.literal('pause') }), z.object({ action: z.literal('start'), id: z.string().optional() }),
                z.object({ action: z.literal('update'), id: z.string(), revision: z.number().int(), text: z.string().trim().min(1).max(128 * 1024) }),
                z.object({ action: z.literal('remove'), id: z.string(), revision: z.number().int() }),
                z.object({ action: z.literal('inject'), id: z.string(), revision: z.number().int() }),
                z.object({ action: z.literal('reorder'), ids: z.array(z.string()).max(100) }),
            ]).parse(raw);
            const queue = scheduler!.queue;
            if (request.action === 'pause') queue.pause();
            else if (request.action === 'start') queue.start(request.id);
            else if (request.action === 'update') queue.update(request.id, request.revision, request.text);
            else if (request.action === 'remove') queue.remove(request.id, request.revision);
            else if (request.action === 'inject') scheduler!.inject(request.id, request.revision);
            else queue.reorder(request.ids);
            return { success: true };
        });
        session.onUserMessage(message => {
            const id = message.meta?.codexInputId ?? message.localKey ?? message.delivery?.id ?? randomUUID();
            scheduler!.submit(id, getUserMessageText(message), message, message.meta?.codexFollowupMode ?? followupMode);
        });
        await done;
    } finally {
        stopping = true; clearInterval(heartbeat); if (cancelTimer) clearTimeout(cancelTimer);
        process.off('SIGINT', stop); process.off('SIGTERM', stop);
        await permissions.cancelAll(); elicitation.cancelAll(); await sideChats?.close(); await agent.close(); await scheduler?.close();
        await metadataQueue; await configurationWork;
        await session.updateMetadata(current => ({ ...current, acp: structuredClone({ ...agent.state, busy: false, closed: true, followupMode, queuedCount: 0, permissionMode, inputCapabilities: { queue: true, replace: true, sideChats: (agent.state.capabilities as any).sessionCapabilities?.fork != null } }), lifecycleState: 'sleeping', lifecycleStateSince: Date.now(), sleepReason: 'runtime-stop' }));
        await session.flush(); session.sendSessionDeath(); await session.close(); mcp.stop();
    }
}
