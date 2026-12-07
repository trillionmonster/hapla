import { spawn } from 'node:child_process';
import { authAndSetupMachineIfNeeded } from '@/ui/auth';
import { ensureDaemonRunning } from '@/daemon/ensureDaemonRunning';
import { antigravityExecutable, runAntigravity } from '@/acp/runAntigravity';

export function parseAntigravityArgs(args: string[]) {
    let resumeId: string | undefined;
    let startedBy: 'daemon' | 'terminal' = 'terminal';
    const nativeArgs: string[] = [];
    for (let index = 0; index < args.length; index++) {
        const arg = args[index];
        if (arg === '--resume') { resumeId = args[++index]; if (!resumeId || resumeId.startsWith('--')) throw new Error('--resume requires an ACP session ID'); }
        else if (arg === '--started-by') { const source = args[++index]; if (source !== 'daemon' && source !== 'terminal') throw new Error('Invalid --started-by'); startedBy = source; }
        else if (arg === '--hapla-starting-mode') { if (args[++index] !== 'remote') throw new Error('Antigravity is controlled through Hapla Web'); }
        else nativeArgs.push(arg);
    }
    return { resumeId, startedBy, args: nativeArgs };
}

export async function handleAntigravityCommand(args: string[]) {
    if (args.includes('--help') || args.includes('-h')) {
        console.log('hapla antigravity [--resume ACP_SESSION_ID] [agy acp flags]\nAlias: hapla agy\nSign in inside this worker: hapla agy --login'); return;
    }
    if (args.length === 1 && args[0] === '--login') {
        await new Promise<void>((resolve, reject) => {
            const child = spawn(antigravityExecutable(), ['acp', '--login'], { stdio: 'inherit' });
            child.once('error', reject); child.once('exit', code => code === 0 ? resolve() : reject(new Error(`Antigravity login exited (${code})`)));
        }); return;
    }
    const parsed = parseAntigravityArgs(args);
    const { credentials } = await authAndSetupMachineIfNeeded();
    await ensureDaemonRunning();
    await runAntigravity({ ...parsed, credentials });
}
