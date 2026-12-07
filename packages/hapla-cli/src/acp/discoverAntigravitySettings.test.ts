import { afterEach, expect, it, vi } from 'vitest';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createAntigravitySettingsDiscovery } from './discoverAntigravitySettings';
let cwd = '';
afterEach(() => { vi.unstubAllEnvs(); if (cwd) rmSync(cwd, { recursive: true, force: true }); });
function setup() {
    cwd = mkdtempSync(join(tmpdir(), 'hapla-acp-discovery-'));
    const file = join(cwd, 'fixture.json'); writeFileSync(file, JSON.stringify({ sessions: {}, observations: [] }));
    vi.stubEnv('HAPLA_AGY_PATH', resolve('../../scripts/acceptance/fixtures/antigravity.cjs'));
    vi.stubEnv('HAPLA_ACP_FIXTURE_STATE', file);
    return { discover: createAntigravitySettingsDiscovery(), observations: () => JSON.parse(readFileSync(file, 'utf8')).observations };
}
it('discovers real native options, deduplicates callers, and never sends a prompt', async () => {
    const { discover, observations } = setup();
    const [first, second] = await Promise.all([discover({ directory: cwd }), discover({ directory: cwd })]);
    expect(first.configOptions.find(option => option.id === 'model')?.currentValue).toBe('model-a');
    expect(second).toEqual(first); expect(first).not.toHaveProperty('sessionId');
    first.configOptions[0].currentValue = 'changed-by-consumer';
    expect((await discover({ directory: cwd })).configOptions[0].currentValue).toBe('model-a');
    expect(observations().filter((row: any) => row.method === 'session/new')).toHaveLength(1);
    expect(observations().filter((row: any) => row.type === 'prompt')).toHaveLength(0);
    await discover({ directory: cwd, refresh: true });
    expect(observations().filter((row: any) => row.method === 'session/new')).toHaveLength(2);
});
it('does not cache a failed lookup and retries with the corrected executable', async () => {
    const { discover } = setup(); vi.stubEnv('HAPLA_AGY_PATH', '/missing-antigravity');
    await expect(discover({ directory: cwd })).rejects.toThrow();
    vi.stubEnv('HAPLA_AGY_PATH', resolve('../../scripts/acceptance/fixtures/antigravity.cjs'));
    await expect(discover({ directory: cwd })).resolves.toHaveProperty('configOptions');
});
it('rejects relative and nonexistent workspaces before starting the native process', async () => {
    const { discover, observations } = setup();
    await expect(discover({ directory: '.' })).rejects.toThrow('absolute');
    await expect(discover({ directory: join(cwd, 'missing') })).rejects.toThrow();
    expect(observations()).toHaveLength(0);
});
