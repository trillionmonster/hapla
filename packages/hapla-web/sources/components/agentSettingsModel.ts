import { acpChoices, type AcpConfiguration } from '@hapla/wire';
import type { Metadata } from '@/sync/storageTypes';
import type { CodexPreferences } from '@/sync/codexPreferences';
import { resolveCodexServiceTier } from '@/sync/codexPreferences';
import type { EffortLevel, ModelMode, PermissionMode } from './modelModeOptions';

import { type AgentProvider } from './agentSettingsProvider';
export { agentNames, resolveSettingsProvider, type AgentProvider } from './agentSettingsProvider';
export type AgentSettingsProps = {
    provider: AgentProvider; sessionId?: string; metadata?: Metadata | null;
    embedded?: boolean; loading?: boolean; loadError?: string; onRetry?: () => void;
    acpConfiguration?: AcpConfiguration; onAcpConfigurationChange?: (configuration: AcpConfiguration) => void;
    permission?: PermissionMode | null; permissions?: PermissionMode[]; onPermissionChange?: (mode: PermissionMode) => void;
    model?: ModelMode | null; models?: ModelMode[]; onModelChange?: (mode: ModelMode) => void;
    effort?: EffortLevel | null; efforts?: EffortLevel[]; onEffortChange?: (level: EffortLevel) => void;
    preferences?: CodexPreferences; onPreferencesChange?: (preferences: Partial<CodexPreferences>) => void;
    onCommand?: (command: string) => void; onClose?: () => void;
};
export type SettingField = {
    id: string; label: string; ariaLabel?: string; type: 'select' | 'boolean'; value: string | boolean;
    options?: Array<{ key: string; name: string; disabled?: boolean }>;
    disabled?: boolean; change: (value: string | boolean) => void | Promise<unknown>;
};
const effortNames: Record<string, string> = { default: '跟随配置', none: '不思考', minimal: '最低', low: '低', medium: '中', high: '高', xhigh: '超高', max: '最高', ultra: 'Ultra' };
type NativeChange = (method: string, value: Record<string, unknown>) => Promise<unknown>;

/** One provider owns every field: native ACP values never mix with generic defaults. */
export function agentSettingsFields(props: AgentSettingsProps, native: NativeChange): SettingField[] {
    if (props.provider === 'antigravity') {
        const runtime = props.metadata?.acp;
        const state = runtime ?? props.acpConfiguration;
        if (!state) return [];
        const local = props.onAcpConfigurationChange;
        const disabled = runtime?.busy || runtime?.closed || props.loading;
        const labels: Record<string, string> = { model: '模型', thought_level: '思考深度', mode: '工作模式' };
        const priorities: Record<string, number> = { model: 0, thought_level: 1, mode: 2 };
        const fields: SettingField[] = [...state.configOptions].sort((a, b) => (priorities[a.category ?? a.id] ?? 3) - (priorities[b.category ?? b.id] ?? 3)).map(option => ({
            id: option.id, label: labels[option.category ?? option.id] ?? option.name,
            type: option.type, value: option.currentValue, disabled,
            options: acpChoices(option).map(choice => ({ key: choice.value, name: choice.name })),
            change: value => local ? local({ ...state, configOptions: state.configOptions.map(item => item.id === option.id ? { ...item, currentValue: value } : item) }) : native('acp-config', { id: option.id, value }),
        }));
        if (state.modes && !state.configOptions.some(option => option.category === 'mode')) {
            fields.splice(state.configOptions.filter(option => (priorities[option.category ?? option.id] ?? 3) < 2).length, 0, { id: 'native-mode', label: '工作模式', type: 'select', value: state.modes.currentModeId,
                disabled,
                options: state.modes.availableModes.map(mode => ({ key: mode.id, name: mode.name })),
                change: value => local ? local({ ...state, modes: { ...state.modes!, currentModeId: String(value) } }) : native('acp-mode', { modeId: value }) });
        }
        if (state.permissionMode !== undefined) fields.push({ id: 'permission', label: '执行权限', type: 'select',
            value: runtime?.permissionMode ?? props.permission?.key ?? 'default', disabled: runtime?.closed || props.loading,
            options: [{ key: 'default', name: '默认审批' }, { key: 'yolo', name: 'YOLO' }],
            change: async value => {
                if (runtime) await native('acp-permission-mode', { mode: value });
                const mode = props.permissions?.find(mode => mode.key === value);
                if (mode) props.onPermissionChange?.(mode);
            } });
        return fields;
    }
    const fields: SettingField[] = [];
    if (props.models?.length && props.onModelChange) fields.push({ id: 'model', label: '模型', type: 'select', value: props.model?.key ?? 'default',
        options: props.models.map(model => ({ key: model.key, name: model.key === 'default' ? '跟随 CLI 配置' : model.name })),
        change: value => { const model = props.models?.find(item => item.key === value); if (model) props.onModelChange?.(model); } });
    if ((props.efforts?.length ?? 0) > 1 && props.onEffortChange) fields.push({ id: 'effort', label: '思考深度', type: 'select', value: props.effort?.key ?? 'default',
        options: props.efforts!.map(level => ({ key: level.key, name: effortNames[level.key] ?? level.name })),
        change: value => { const level = props.efforts?.find(item => item.key === value); if (level) props.onEffortChange?.(level); } });
    if (props.provider === 'codex' && props.preferences && props.onPreferencesChange) fields.push({
        id: 'collaboration', label: '工作模式', type: 'select', value: props.preferences.collaborationMode,
        options: [{ key: 'default', name: '执行' }, { key: 'plan', name: '规划' }],
        change: value => props.onPreferencesChange?.({ collaborationMode: value as 'default' | 'plan' }),
    });
    if (props.permissions?.length && props.onPermissionChange) fields.push({ id: 'permission', label: '执行权限', type: 'select', value: props.permission?.key ?? 'default',
        options: props.permissions.map(mode => ({ key: mode.key, name: mode.name })),
        change: value => { const mode = props.permissions?.find(item => item.key === value); if (mode) props.onPermissionChange?.(mode); } });
    if (props.provider === 'codex' && props.preferences && props.onPreferencesChange) {
        fields.push({ id: 'verbosity', label: '回复长度', type: 'select', value: props.preferences.verbosity,
            options: [{ key: 'default', name: '默认' }, { key: 'low', name: '简洁' }, { key: 'medium', name: '适中' }, { key: 'high', name: '详细' }],
            change: value => props.onPreferencesChange?.({ verbosity: value as CodexPreferences['verbosity'] }) });
        const tiers = props.model?.supportedServiceTiers ?? [];
        fields.push({ id: 'service', label: '响应速度', type: 'select', value: resolveCodexServiceTier(props.preferences.serviceTier, tiers),
            options: [{ key: 'default', name: '默认' }, { key: 'standard', name: '标准' }, ...tiers.filter(tier => !['default', 'standard'].includes(tier)).map(tier => ({ key: tier, name: ['fast', 'priority'].includes(tier) ? 'Fast' : tier }))],
            change: value => props.onPreferencesChange?.({ serviceTier: String(value) }) });
    }
    return fields;
}
