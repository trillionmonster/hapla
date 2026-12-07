export type AgentProvider = 'claude' | 'codex' | 'antigravity';
export const agentNames: Record<AgentProvider, string> = { claude: 'Claude Code', codex: 'Codex', antigravity: 'Antigravity' };
export function resolveSettingsProvider(flavor?: string | null, agent?: AgentProvider): AgentProvider {
    return flavor === 'antigravity' || flavor === 'codex' || flavor === 'claude' ? flavor : agent ?? 'claude';
}

export const agentOrder: readonly AgentProvider[] = ['codex', 'claude', 'antigravity'];

type AcpRuntime = Pick<import('@/sync/storageTypes').Session, 'id' | 'conversationId' | 'active' | 'createdAt' | 'metadata'>;
/** Native identity and conversation scope both matter when choosing a replacement. */
export function latestAcpRuntime<T extends AcpRuntime>(source: T | undefined, sessions: Record<string, T>, activeOnly = false): T | undefined {
    if (source?.metadata?.flavor !== 'antigravity' || !source.metadata.acp?.sessionId) return;
    const nativeId = source.metadata.acp.sessionId;
    const sameConversation = (candidate: AcpRuntime) => source.conversationId && candidate.conversationId
        ? source.conversationId === candidate.conversationId
        : (source.metadata?.conversationRootSessionId ?? source.id) === (candidate.metadata?.conversationRootSessionId ?? candidate.id);
    return Object.values(sessions).filter(candidate => (!activeOnly || (candidate.active && !candidate.metadata?.acp?.closed))
        && candidate.metadata?.flavor === 'antigravity'
        && candidate.metadata.acp?.sessionId === nativeId
        && sameConversation(candidate))
        .sort((a, b) => b.createdAt - a.createdAt)[0];
}

/** Historical links keep their transcript while settings address the resumed native session. */
export function resumedAcpSettingsRuntime<T extends AcpRuntime>(source: T | undefined, sessions: Record<string, T>): T | undefined {
    return source?.metadata?.acp?.closed ? latestAcpRuntime(source, sessions, true) : undefined;
}
