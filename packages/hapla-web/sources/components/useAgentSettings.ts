import * as React from 'react';
import { apiSocket } from '@/sync/apiSocket';
import { storage } from '@/sync/storage';
import { resumedAcpSettingsRuntime } from './agentSettingsProvider';
import { agentSettingsFields, type AgentSettingsProps, type SettingField } from './agentSettingsModel';

export function useAgentSettings(props: AgentSettingsProps) {
    const resumed = storage(state => props.provider === 'antigravity' && props.sessionId
        ? resumedAcpSettingsRuntime(state.sessions[props.sessionId], state.sessions) : undefined);
    const options = resumed ? { ...props, metadata: resumed.metadata, sessionId: resumed.id } : props;
    const [busy, setBusy] = React.useState(false);
    const [error, setError] = React.useState('');
    const pending = React.useRef(false);
    React.useEffect(() => { setError(''); }, [options.provider, options.sessionId]);
    const native = (method: string, params: Record<string, unknown>) => apiSocket.sessionCommand(options.sessionId!, method, params);
    const fields = agentSettingsFields(options, native);
    const change = async (field: SettingField, value: string | boolean) => {
        if (pending.current || field.disabled) return;
        pending.current = true; setBusy(true); setError('');
        try { await field.change(value); }
        catch (problem) { setError(problem instanceof Error ? problem.message : '设置失败，请重试'); }
        finally { pending.current = false; setBusy(false); }
    };
    const acp = options.provider === 'antigravity' ? options.metadata?.acp : undefined;
    const notice = props.loading ? '正在读取可用配置…' : props.provider === 'antigravity' && !acp && !props.acpConfiguration && !props.loadError
        ? props.sessionId ? '正在读取 Antigravity 的会话配置…' : '选择执行器和目录后读取可用配置。'
        : acp?.busy ? '任务运行中，完成后可调整模型与模式。' : acp?.closed ? '会话恢复后可调整配置。' : '';
    return { fields, change, busy, error: error || props.loadError, notice, commands: acp?.commands ?? [], queuedCount: acp?.queuedCount ?? 0 };
}
