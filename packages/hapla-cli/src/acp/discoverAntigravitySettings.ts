import { realpath, stat } from 'node:fs/promises';
import { isAbsolute } from 'node:path';
import { z } from 'zod';
import { AcpAgent } from './AcpAgent';
import { antigravityExecutable } from './antigravityExecutable';
import type { AcpConfiguration } from '@hapla/wire';

/** Native options require session/new. No prompt, model request, or Hapla conversation is created. */
export function createAntigravitySettingsDiscovery() {
    const cache = new Map<string, { expires: number; value: Promise<AcpConfiguration> }>();
    return async (raw: unknown): Promise<AcpConfiguration> => {
        const { directory, refresh } = z.object({ directory: z.string().min(1), refresh: z.boolean().optional() }).strict().parse(raw);
        if (!isAbsolute(directory)) throw new Error('Select an absolute workspace directory');
        const cwd = await realpath(directory);
        if (!(await stat(cwd)).isDirectory()) throw new Error('Workspace is not a directory');
        const previous = cache.get(cwd);
        if (!refresh && previous && previous.expires > Date.now()) return structuredClone(await previous.value);
        const agent = new AcpAgent();
        const value = (async () => {
            const timer = setTimeout(() => agent.connection.close(), 30_000);
            try {
                await agent.open({ command: antigravityExecutable(), cwd });
                return structuredClone({ configOptions: agent.state.configOptions, modes: agent.state.modes, permissionMode: 'default' as const });
            } finally { clearTimeout(timer); await agent.close(); }
        })();
        const entry = { expires: Date.now() + 5 * 60_000, value };
        cache.set(cwd, entry);
        if (cache.size > 32) cache.delete(cache.keys().next().value!);
        try { return structuredClone(await value); }
        catch (error) { if (cache.get(cwd) === entry) cache.delete(cwd); throw error; }
    };
}
