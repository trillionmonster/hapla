import { afterEach, expect, it, vi } from 'vitest';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { AcpAgent } from './AcpAgent';
import { AcpSideChats } from './AcpSideChats';
const fixture = resolve('../../scripts/acceptance/fixtures/antigravity.cjs');
const resources: Array<{ dir: string; source: AcpAgent; managers: AcpSideChats[] }> = [];
async function setup() {
    const dir = mkdtempSync(join(tmpdir(), 'acp-side-')); const state = join(dir, 'state.json');
    writeFileSync(state, JSON.stringify({ sessions: {}, observations: [] })); vi.stubEnv('HAPLA_ACP_FIXTURE_STATE', state);
    const source = new AcpAgent(); await source.open({ command: fixture, cwd: dir });
    const resource = { dir, source, managers: [] as AcpSideChats[] }; resources.push(resource);
    const create = () => { const manager = new AcpSideChats({ file: join(dir, 'sides.json'), source, open: { command: fixture, cwd: dir, args: [], mcpServers: [] }, context: () => 'ACP_HOLD is unfinished reference material', images: async () => [], changed: () => {} }); resource.managers.push(manager); return manager; };
    const manager = create(); return { source, manager, create, dir, state, read: () => JSON.parse(readFileSync(state, 'utf8')) };
}
afterEach(async () => { for (const r of resources.splice(0)) { for (const manager of r.managers) await manager.close(); await r.source.close(); rmSync(r.dir, { recursive: true, force: true }); } vi.unstubAllEnvs(); });
const idle = async (manager: AcpSideChats) => vi.waitFor(() => expect(manager.snapshot().at(-1)?.status).toBe('idle'));
it('forks real native fixture context while main work continues, and isolates later side memory', async () => {
    const { source, manager, read } = await setup();
    await source.prompt([{ type: 'text', text: 'ACP_REMEMBER parent-secret' }]);
    const running = source.prompt([{ type: 'text', text: 'ACP_HOLD' }]);
    let mainFinished = false; void running.then(() => { mainFinished = true; });
    const side = await manager.submit({ id: 'request-1', text: 'ACP_READ_MEMORY' }); await idle(manager);
    expect(manager.snapshot()[0].messages.at(-1)?.text).toContain('parent-secret'); expect(mainFinished).toBe(false);
    expect(manager.snapshot()[0].threadId).not.toBe(source.state.sessionId);
    await manager.submit({ id: 'request-2', chatId: side.id, text: 'ACP_REMEMBER side-secret' }); await idle(manager);
    source.cancel(); await running;
    const text: string[] = []; source.onUpdate = update => { if (update.content?.text) text.push(update.content.text); };
    await source.prompt([{ type: 'text', text: 'ACP_READ_MEMORY' }]); expect(text.join('')).toContain('parent-secret'); expect(text.join('')).not.toContain('side-secret');
    expect(read().observations.filter((row: any) => row.method === 'session/fork')).toHaveLength(1);
});
it('retains a prepared side on native fork failure and reuses the same submission on retry', async () => {
    const { manager, state, read } = await setup(); writeFileSync(state, JSON.stringify({ ...read(), failFork: true }));
    await expect(manager.submit({ id: 'same-request', text: 'question' })).rejects.toThrow('fork failed');
    expect(manager.snapshot()[0].messages).toHaveLength(0);
    const result = await manager.submit({ id: 'same-request', text: 'question' }); await idle(manager);
    expect(await manager.submit({ id: 'same-request', text: 'question' })).toEqual(result);
    expect(manager.snapshot()).toHaveLength(1); expect(manager.snapshot()[0].messages.filter(m => m.role === 'user')).toHaveLength(1);
});
it('declines side approvals without borrowing the main YOLO policy or modifying a file', async () => {
    const { manager, dir } = await setup(); await manager.submit({ id: 'deny-write', text: 'ACP_PERMISSION' }); await idle(manager);
    expect(existsSync(join(dir, 'acp-result.txt'))).toBe(false);
    expect(manager.snapshot()[0].messages.at(-1)?.text).toContain('permission declined');
});
it('stops only the side prompt and restores its native ID after closing without replaying generation', async () => {
    const { source, manager, create, read } = await setup(); const main = source.prompt([{ type: 'text', text: 'ACP_HOLD_MAIN' }]);
    const side = await manager.submit({ id: 'side-hold', text: 'ACP_HOLD_SIDE' });
    await manager.stop(side.id); expect(manager.snapshot()[0].status).toBe('interrupted');
    const nativeId = manager.snapshot()[0].threadId; await manager.close();
    const next = create(); const before = read().observations.filter((row: any) => row.type === 'prompt').length;
    expect(next.snapshot()[0].threadId).toBe(nativeId); await new Promise(r => setTimeout(r, 10));
    expect(read().observations.filter((row: any) => row.type === 'prompt')).toHaveLength(before);
    await next.submit({ id: 'side-next', chatId: side.id, text: 'side after restore' }); await idle(next);
    expect(next.snapshot()[0].threadId).toBe(nativeId);
    source.cancel(); await main;
});
