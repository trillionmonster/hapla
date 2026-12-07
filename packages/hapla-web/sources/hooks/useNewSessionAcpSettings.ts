import * as React from 'react';
import type { AcpConfiguration } from '@hapla/wire';
import { validateAcpConfigValue } from '@hapla/wire';
import { apiSocket } from '@/sync/apiSocket';
import { storage } from '@/sync/storage';

import type { NewSessionAcpDraft as AcpDraft } from '@/sync/persistence';
export function useNewSessionAcpSettings(options: {
    enabled: boolean; machineId: string | null; directory: string; online: boolean;
    draft?: AcpDraft; onDraft: (draft: AcpDraft) => void;
}) {
    const scope = JSON.stringify([options.machineId, options.directory]);
    const [state, setState] = React.useState<{ scope: string; configuration?: AcpConfiguration; loading: boolean; error: string }>({ scope: '', loading: false, error: '' });
    const [revision, retry] = React.useReducer(value => value + 1, 0);
    React.useEffect(() => {
        if (!options.enabled || !options.machineId || !options.online) return;
        let cancelled = false;
        // Older workers can still supply a real catalog through a recent ACP session.
        const recent = Object.values(storage.getState().sessions)
            .filter(session => session.metadata?.machineId === options.machineId && session.metadata?.flavor === 'antigravity' && session.metadata?.acp?.configOptions?.length)
            .sort((a, b) => Number(b.metadata?.path === options.directory) - Number(a.metadata?.path === options.directory) || b.updatedAt - a.updatedAt)[0]?.metadata?.acp;
        const cached = recent ? { configOptions: recent.configOptions, modes: recent.modes, permissionMode: recent.permissionMode } : undefined;
        setState({ scope, configuration: cached, loading: !cached, error: '' });
        void apiSocket.machineRPC<AcpConfiguration & { error?: string }, { directory: string; refresh: boolean }>(options.machineId, 'get-antigravity-settings', { directory: options.directory, refresh: revision > 0 }, 35_000)
            .then(result => {
                if (result?.error) throw new Error(result.error);
                if (!Array.isArray(result?.configOptions)) throw new Error('执行器未返回 Antigravity 配置，请更新执行器后重试。');
                if (!cancelled) setState({ scope, configuration: result, loading: false, error: '' });
            }).catch(error => {
                if (!cancelled) setState({ scope, configuration: cached, loading: false, error: cached ? '' : error instanceof Error ? error.message : '读取配置失败，请重试' });
            });
        return () => { cancelled = true; };
    }, [scope, options.enabled, options.online, revision]);
    const configuration = state.scope === scope ? state.configuration : undefined;
    const values = options.draft?.scope === scope ? options.draft : undefined;
    const selected = configuration ? {
        ...configuration,
        configOptions: configuration.configOptions.map(option => values && option.id in values.values && validateAcpConfigValue(option, values.values[option.id]) ? { ...option, currentValue: values.values[option.id] } : option),
        modes: configuration.modes && values?.modeId && configuration.modes.availableModes.some(mode => mode.id === values.modeId) ? { ...configuration.modes, currentModeId: values.modeId } : configuration.modes,
    } : undefined;
    const change = (next: AcpConfiguration) => options.onDraft({ scope, values: Object.fromEntries(next.configOptions.map(option => [option.id, option.currentValue])), modeId: next.modes?.currentModeId });
    return { configuration: selected, change, retry, loading: options.enabled && options.online && (!configuration && (state.scope !== scope || state.loading)), error: options.enabled && !options.online ? '执行器离线，连接后重试。' : state.scope === scope ? state.error : '' };
}

/** Finish native setup before the first message; any failure leaves the new-session draft intact. */
export async function applyInitialAcpConfiguration(sessionId: string, configuration?: AcpConfiguration, permissionMode?: string) {
    if (permissionMode === 'yolo' && configuration?.permissionMode === undefined) throw new Error('当前执行器尚不支持 Antigravity YOLO，请更新执行器后重试。');
    if (!configuration) return;
    const current = storage.getState().sessions[sessionId]?.metadata?.acp;
    for (const option of configuration.configOptions) {
        if (current?.configOptions.find(item => item.id === option.id)?.currentValue === option.currentValue) continue;
        await apiSocket.sessionCommand(sessionId, 'acp-config', { id: option.id, value: option.currentValue });
    }
    if (configuration.modes && !configuration.configOptions.some(option => option.category === 'mode') && current?.modes?.currentModeId !== configuration.modes.currentModeId) {
        await apiSocket.sessionCommand(sessionId, 'acp-mode', { modeId: configuration.modes.currentModeId });
    }
    if (configuration.permissionMode !== undefined && permissionMode !== undefined && current?.permissionMode !== permissionMode) {
        await apiSocket.sessionCommand(sessionId, 'acp-permission-mode', { mode: permissionMode });
    }
}
