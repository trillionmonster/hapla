import * as React from 'react';
import { View, Text } from 'react-native';
import { useUnistyles } from 'react-native-unistyles';
import { ItemList } from './ItemList';
import { AgentSelector } from './AgentSelector';
import { AgentSettings } from './AgentSettings';
import { agentNames, type AgentProvider } from './agentSettingsProvider';
import { useAllMachines, useSetting, useSettingMutable, storage } from '@/sync/storage';
import { getAvailableModels, resolveModelCatalog, getEffortLevelsForModel, getHardcodedPermissionModes } from './modelModeOptions';
import { resolveAgentDefaults, type AgentDefaultProfile } from '@/sync/agentDefaults';
import { defaultCodexPreferences } from '@/sync/codexPreferences';
import { useNewSessionAcpSettings } from '@/hooks/useNewSessionAcpSettings';
import { isMachineOnline } from '@/utils/machineUtils';
import { t } from '@/text';
const agents = [{ key: 'codex' }, { key: 'claude' }, { key: 'antigravity' }] as const;

export default function NewSessionDefaultsSettings() {
    const { theme } = useUnistyles();
    const machines = useAllMachines({ includeOffline: true });
    const [agent, setAgent] = useSettingMutable('newSessionDefaultAgent');
    const [profiles, setProfiles] = useSettingMutable('agentConfigurationDefaults');
    useSetting('newSessionDefaultModel'); useSetting('newSessionDefaultEffort'); useSetting('newSessionDefaultPermissionMode'); useSetting('newSessionDefaultServiceTier');
    const profile = resolveAgentDefaults(agent, storage.getState().settings);
    const change = (patch: Partial<AgentDefaultProfile>) => setProfiles({ ...profiles, [agent]: { ...profile, ...patch } });
    const machine = machines.find(candidate => isMachineOnline(candidate) && candidate.metadata?.cliAvailability?.[agent]) ?? machines.find(isMachineOnline) ?? machines[0];
    const directory = machine?.metadata?.homeDir ?? '/';
    const native = useNewSessionAcpSettings({ enabled: agent === 'antigravity', machineId: machine?.id ?? null, directory,
        online: !!machine && isMachineOnline(machine), draft: profile.acp ? { scope: JSON.stringify([machine?.id ?? null, directory]), ...profile.acp } : undefined,
        onDraft: ({ values, modeId }) => change({ acp: { values, modeId } }) });
    const models = getAvailableModels(agent, { models: resolveModelCatalog(agent, machine?.metadata) } as any, t);
    const model = models.find(candidate => candidate.key === profile.model) ?? models[0];
    const efforts = getEffortLevelsForModel(agent, model.key, models);
    const permissions = getHardcodedPermissionModes(agent, t);
    const preferences = profile.preferences ?? defaultCodexPreferences;
    return <ItemList><View style={{ width: '100%', maxWidth: 800, alignSelf: 'center', padding: 20, gap: 8 }}>
        <Text style={{ color: theme.colors.textSecondary, fontSize: 13, lineHeight: 20 }}>为每个 Agent 保存默认配置，新建会话会自动带入。</Text>
        <AgentSelector value={agent} agents={agents} onChange={setAgent} />
        <View style={{ backgroundColor: theme.colors.surface, borderWidth: 1, borderColor: theme.colors.divider, borderRadius: 12, padding: 14 }}>
            <AgentSettings embedded provider={agent as AgentProvider}
                model={model} models={models} onModelChange={next => change({ model: next.key, effort: next.supportedEffortLevels?.includes(profile.effort) ? profile.effort : 'default' })}
                effort={efforts.find(candidate => candidate.key === profile.effort) ?? efforts[0]} efforts={efforts} onEffortChange={next => change({ effort: next.key })}
                permission={permissions.find(candidate => candidate.key === profile.permission) ?? permissions[0]} permissions={permissions} onPermissionChange={next => change({ permission: next.key })}
                preferences={preferences} onPreferencesChange={patch => change({ preferences: { ...preferences, ...patch } })}
                acpConfiguration={native.configuration} onAcpConfigurationChange={native.change}
                loading={agent === 'antigravity' && native.loading} loadError={agent === 'antigravity' ? native.error : undefined} onRetry={agent === 'antigravity' ? native.retry : undefined} />
        </View>
        <Text style={{ color: theme.colors.textSecondary, fontSize: 12, lineHeight: 20 }}>{machine ? `${agentNames[agent]} · ${machine.metadata?.displayName ?? machine.metadata?.host ?? ''}` : '连接执行器后读取可用配置'}</Text>
    </View></ItemList>;
}
