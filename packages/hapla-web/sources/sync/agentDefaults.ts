import type { Settings } from './settings';
import type { AgentProvider } from '@/components/agentSettingsProvider';
import { defaultCodexPreferences, type CodexPreferences } from './codexPreferences';

export type AgentDefaultProfile = {
    model: string; effort: string; permission: string;
    preferences?: CodexPreferences;
    acp?: { values: Record<string, string | boolean>; modeId?: string };
};
export function resolveAgentDefaults(provider: AgentProvider, settings: Pick<Settings, 'agentConfigurationDefaults' | 'newSessionDefaultAgent' | 'newSessionDefaultModel' | 'newSessionDefaultEffort' | 'newSessionDefaultPermissionMode' | 'newSessionDefaultServiceTier'>): AgentDefaultProfile {
    const saved = settings.agentConfigurationDefaults[provider];
    if (saved) return { ...saved, preferences: { ...defaultCodexPreferences, ...saved.preferences } };
    const legacy = settings.newSessionDefaultAgent === provider;
    return { model: legacy ? settings.newSessionDefaultModel : 'default', effort: legacy ? settings.newSessionDefaultEffort : 'default',
        permission: legacy ? settings.newSessionDefaultPermissionMode : provider === 'codex' ? 'yolo' : 'default',
        preferences: { ...defaultCodexPreferences, serviceTier: provider === 'codex' ? settings.newSessionDefaultServiceTier : 'default' } };
}
