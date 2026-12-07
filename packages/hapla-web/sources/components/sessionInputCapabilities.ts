import type { Session } from '@/sync/storageTypes';
import type { ComposerDelivery } from './codexFollowupModes';

type InputSession = Pick<Session, 'metadata' | 'agentState'>;
export const isAcpSession = (session?: InputSession | null) => session?.metadata?.flavor === 'antigravity';
export function sessionDeliveryModes(session?: InputSession | null): ComposerDelivery[] {
    if (!isAcpSession(session)) return ['steer', 'queue', 'btw', 'replace'];
    const capabilities = session?.metadata?.acp?.inputCapabilities;
    return ['steer', 'queue', ...(capabilities?.sideChats ? ['btw' as const] : []), ...(capabilities?.replace ? ['replace' as const] : [])];
}
export const sessionInputQueue = (session?: InputSession | null) => isAcpSession(session) ? session?.agentState?.acpInputs : session?.agentState?.codexInputs;
export const sessionSideChats = (session?: InputSession | null) => (isAcpSession(session) ? session?.agentState?.acpSideChats : session?.agentState?.codexSideChats) ?? [];
export const sessionInputMethod = (session: InputSession | null | undefined, operation: 'queue' | 'side-send' | 'side-action') => `${isAcpSession(session) ? 'acp' : 'codex'}-${operation}`;
