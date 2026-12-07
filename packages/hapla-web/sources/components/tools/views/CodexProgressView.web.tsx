import * as React from 'react';
import Ionicons from '@expo/vector-icons/Ionicons';
import { codexToolPresentation } from '@/utils/codexToolPresentation';
import { useWorkspaceControlStyle } from '@/components/WorkspaceControl.web';
import type { ToolViewProps } from './_all';
import './codexProgress.css';

export const CodexProgressView = React.memo<ToolViewProps>(({ tool }) => {
    const style = useWorkspaceControlStyle();
    const data = codexToolPresentation(tool);
    const [sourcesExpanded, setSourcesExpanded] = React.useState(false);
    const sourcesId = React.useId();
    return <div className="hapla-codex-progress" style={style}>
        {tool.name === 'CodexPlan' ? <>
            <div className="hapla-progress-summary"><span>{data.explanation || '按步骤推进任务'}</span><span>{data.plan.filter(step => step.status === 'completed').length} / {data.plan.length} 完成</span></div>
            <ol className="hapla-plan-steps" aria-label="任务计划步骤">{data.plan.map((step, i) => <li key={i} data-state={step.status}>
                <span className="hapla-plan-marker" aria-label={step.status === 'completed' ? '已完成' : step.status === 'inProgress' ? '进行中' : '待开始'}>
                    {step.status === 'completed' ? <Ionicons name="checkmark" size={13} color="currentColor" /> : i + 1}
                </span><span>{step.text}</span>{step.status === 'inProgress' && <small>进行中</small>}
            </li>)}</ol>
        </> : tool.name === 'CodexWebSearch' ? <>
            {!!data.query && <p className="hapla-search-query" title={data.query}>{data.query}</p>}
            <div id={sourcesId} className="hapla-search-sources">{(sourcesExpanded ? data.sources : data.sources.slice(0, 3)).map((source, i) => <a key={`${source.url}:${i}`} href={source.url} target="_blank" rel="noopener noreferrer" title={source.title}>
                <span className="hapla-source-number">{i + 1}</span><span><strong>{source.title}</strong><small>{new URL(source.url).hostname}</small>{sourcesExpanded && source.snippet && <p>{source.snippet}</p>}</span>
                <Ionicons name="open-outline" size={15} color="currentColor" aria-hidden />
            </a>)}</div>
            {data.sources.length > 3 && <button type="button" className="hapla-sources-toggle" aria-label={sourcesExpanded ? '收起来源' : `展开其余 ${data.sources.length - 3} 条来源`} aria-expanded={sourcesExpanded} aria-controls={sourcesId} onClick={() => setSourcesExpanded(value => !value)}>
                {sourcesExpanded ? '收起来源' : `展开其余 ${data.sources.length - 3} 条来源`}<Ionicons name={sourcesExpanded ? 'chevron-up' : 'chevron-down'} size={12} color="currentColor" aria-hidden />
            </button>}
        </> : <>
            <div className="hapla-progress-summary"><strong>{data.operation || '子任务动态'}</strong>{!!data.model && <span>{data.model}</span>}{data.failed && <span role="status">调用失败</span>}</div>
            {!!data.prompt && <details className="hapla-agent-task" open={data.prompt.length <= 240}><summary>任务说明</summary><p>{data.prompt}</p></details>}
            {data.agents.length > 0 && <div className="hapla-agent-snapshots" aria-label="本次返回的子 agent 状态">
                {data.agents.map((agent, i) => <div className="hapla-agent-snapshot" key={agent.id} data-failed={agent.failed}>
                    <div className="hapla-agent-heading"><Ionicons name="person-outline" size={15} color="currentColor" /><strong>{agent.label === agent.id ? `子任务 ${i + 1}` : agent.label}</strong><span className="hapla-agent-status">{agent.status}</span></div>
                    <code className="hapla-agent-id" title={agent.id}>{agent.id}</code>
                    {!!agent.message && <div className="hapla-agent-result">{agent.message}</div>}
                </div>)}
                <small className="hapla-agent-snapshot-note">本次协作返回的状态，后续结果将在新的记录中显示。</small>
            </div>}
        </>}
    </div>;
});
