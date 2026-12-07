import type { AcpPermissionMode } from '@hapla/wire';

/** A native bypass request becomes a revocable ACP-client approval policy. */
export function antigravityPermissionSetup(args: string[], restored?: AcpPermissionMode) {
    let requested: AcpPermissionMode = 'default';
    const nativeArgs = args.filter(arg => {
        if (arg === '--dangerously-skip-permissions') { requested = 'yolo'; return false; }
        if (!arg.startsWith('--dangerously-skip-permissions=')) return true;
        const value = arg.slice(arg.indexOf('=') + 1);
        if (!['true', 'false'].includes(value)) throw new Error('--dangerously-skip-permissions must be true or false');
        requested = value === 'true' ? 'yolo' : 'default'; return false;
    });
    return { args: nativeArgs, mode: restored ?? requested };
}
