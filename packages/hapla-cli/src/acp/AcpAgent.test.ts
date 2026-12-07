import { afterEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve, join } from 'node:path';
import { AcpAgent } from './AcpAgent';
import { AcpConnection } from './AcpConnection';

const fixture = resolve('../../scripts/acceptance/fixtures/antigravity.cjs');
const agents: AcpAgent[] = [];
const connections: AcpConnection[] = [];
const directories: string[] = [];
function setup() {
    const cwd = mkdtempSync(join(tmpdir(), 'hapla-acp-')); directories.push(cwd);
    const file = join(cwd, 'state.json'); writeFileSync(file, JSON.stringify({ sessions: {}, observations: [] }));
    vi.stubEnv('HAPLA_ACP_FIXTURE_STATE', file);
    const agent = new AcpAgent(); agents.push(agent);
    return { agent, cwd, file, read: () => JSON.parse(readFileSync(file, 'utf8')) };
}
afterEach(async () => { for (const agent of agents.splice(0)) await agent.close(); for (const conn of connections.splice(0)) conn.close(); for (const dir of directories.splice(0)) rmSync(dir, { recursive: true, force: true }); vi.unstubAllEnvs(); });

describe('Antigravity ACP v1', () => {
    it('negotiates capabilities and round-trips opaque select and boolean config values', async () => {
        const { agent, cwd, read } = setup(); await agent.open({ command: fixture, cwd });
        expect(agent.state.sessionId).toBe('native-acp-fixture');
        await agent.setConfig('model', 'model-b'); await agent.setConfig('fast', true);
        expect(read().observations).toContainEqual({ type: 'config', id: 'fast', value: true, valueType: 'boolean' });
        await expect(agent.setConfig('model', 'invented')).rejects.toThrow('not available');
        await expect(agent.setConfig('fast', 'true')).rejects.toThrow('not available');
        expect((await agent.list()).sessions[0].sessionId).toBe(agent.state.sessionId);
    });
    it('restores the same native session and saved options without creating another session', async () => {
        const { agent, cwd, read } = setup(); await agent.open({ command: fixture, cwd }); await agent.setConfig('thinking', 'high');
        const restored = structuredClone(agent.state); await agent.close();
        const next = new AcpAgent(); agents.push(next); await next.open({ command: fixture, cwd, resumeId: restored.sessionId, restored });
        expect(next.state.configOptions.find(row => row.id === 'thinking')?.currentValue).toBe('high');
        expect(read().observations.filter((row: any) => row.method === 'session/new')).toHaveLength(1);
        expect(read().observations.some((row: any) => row.method === 'session/resume')).toBe(true);
    });
    it('uses advertised load fallback and suppresses duplicate history replay', async () => {
        const { agent, cwd, read } = setup(); vi.stubEnv('HAPLA_ACP_FIXTURE_LOAD_ONLY', '1');
        const updates: any[] = []; agent.onUpdate = value => updates.push(value);
        await agent.open({ command: fixture, cwd, resumeId: 'original-id' });
        expect(agent.state.sessionId).toBe('original-id');
        expect(updates.some(row => row.content?.text === 'ACP_REPLAY_SENTINEL')).toBe(false);
        expect(read().observations.some((row: any) => row.method === 'session/load')).toBe(true);
    });
    it('keeps rejected native configuration unchanged and allows retry', async () => {
        const { agent, cwd, file, read } = setup(); await agent.open({ command: fixture, cwd });
        writeFileSync(file, JSON.stringify({ ...read(), failConfig: true }));
        await expect(agent.setConfig('model', 'model-b')).rejects.toThrow('rejected configuration');
        expect(agent.state.configOptions[0].currentValue).toBe('model-a');
        await agent.setConfig('model', 'model-b'); expect(agent.state.configOptions[0].currentValue).toBe('model-b');
    });
    it('does not persist metadata for every output chunk; waits for native cancellation', async () => {
        const { agent, cwd } = setup(); await agent.open({ command: fixture, cwd });
        await vi.waitFor(() => expect(agent.state.commands).toHaveLength(2));
        const update = vi.fn(); agent.onState = update;
        await agent.prompt([{ type: 'text', text: 'hello' }]); expect(update).not.toHaveBeenCalled();
        const prompt = agent.prompt([{ type: 'text', text: 'ACP_HOLD' }]); agent.cancel();
        await expect(prompt).resolves.toEqual({ stopReason: 'cancelled' });
    });
    it('rejects incompatible protocol versions', async () => {
        const { agent, cwd } = setup(); vi.stubEnv('HAPLA_ACP_FIXTURE_VERSION', '2');
        await expect(agent.open({ command: fixture, cwd })).rejects.toThrow('Unsupported ACP protocol version');
    });
});

describe('ACP transport lifecycle', () => {
    it('times out a request without corrupting subsequent IDs', async () => {
        const { cwd } = setup(); const connection = new AcpConnection(); connections.push(connection);
        connection.start(fixture, ['acp'], cwd);
        await expect(connection.request('test/hold', {}, 50)).rejects.toThrow('timed out');
        await expect(connection.request('test/echo', { text: '中文\nline' })).resolves.toEqual({ text: '中文\nline' });
    });
    it('rejects all in-flight prompts when the native process crashes', async () => {
        const { cwd } = setup(); const connection = new AcpConnection(); connections.push(connection);
        connection.start(fixture, ['acp'], cwd);
        const first = expect(connection.request('test/hold', {}, 0)).rejects.toThrow('exited');
        const second = expect(connection.request('test/crash', {}, 0)).rejects.toThrow('exited');
        await Promise.all([first, second]);
    });
});
