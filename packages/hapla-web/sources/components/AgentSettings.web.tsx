import * as React from 'react';
import { useWorkspaceControlStyle } from './WorkspaceControl.web';
import { agentNames, type AgentSettingsProps } from './agentSettingsModel';
import { useAgentSettings } from './useAgentSettings';
import './agentSettings.css';

export function AgentSettings(props: AgentSettingsProps) {
    const settings = useAgentSettings(props);
    const style = useWorkspaceControlStyle();
    return <section className={`hapla-agent-settings${props.embedded ? ' is-embedded' : ''}`}  aria-label={`${agentNames[props.provider]} 设置`} data-agent={props.provider} style={style}>
        {!props.embedded && <header><strong>{agentNames[props.provider]} 设置</strong>{props.onClose && <button type="button" aria-label="关闭会话设置" onClick={props.onClose}>×</button>}</header>}
        {settings.notice && <p className="hapla-agent-settings-note" role="status">{settings.notice}</p>}
        <div className="hapla-agent-settings-fields">{settings.fields.map(field => <label key={field.id} className="hapla-agent-setting">
            <span>{field.label}</span>
            {field.type === 'boolean'
                ? <input type="checkbox" role="switch" aria-label={field.ariaLabel ?? field.label} checked={field.value === true} disabled={settings.busy || field.disabled} onChange={event => void settings.change(field, event.target.checked)} />
                : <select aria-label={field.ariaLabel ?? field.label} value={String(field.value)} disabled={settings.busy || field.disabled} onChange={event => void settings.change(field, event.target.value)}>
                    {field.options?.map(option => <option key={option.key} value={option.key} disabled={option.disabled}>{option.name}</option>)}
                </select>}
        </label>)}</div>
        {settings.queuedCount > 0 && <p className="hapla-agent-settings-note">{settings.queuedCount} 条消息等待下一轮处理</p>}
        {settings.commands.length > 0 && <details className="hapla-agent-commands"><summary>命令 <span>{settings.commands.length}</span></summary>
            {settings.commands.map(command => <button key={command.name} type="button" aria-label={`/${command.name}: ${command.description}`} onClick={() => props.onCommand?.(`/${command.name} `)}>
                <code>/{command.name}</code><span>{command.description}</span>
            </button>)}
        </details>}
        {settings.error && <p className="hapla-agent-settings-error" role="alert">{settings.error}{props.onRetry && <button type="button" onClick={props.onRetry}>重新读取配置</button>}</p>}
    </section>;
}
