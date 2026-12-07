import type { ToolCall } from '@/sync/typesMessage';

const object = (value: unknown): Record<string, any> => value && typeof value === 'object' && !Array.isArray(value) ? value : {};
const text = (value: unknown): string => typeof value === 'string' ? value : '';
const operations: Record<string, string> = {
    spawnAgent: '分配任务', sendInput: '发送任务', resumeAgent: '恢复任务', wait: '等待结果',
    closeAgent: '关闭子 agent', sendMessage: '发送消息', followupTask: '追加任务',
    interruptAgent: '中断任务', listAgents: '查看子 agent',
};
const statuses: Record<string, string> = {
    pendingInit: '准备中', running: '执行中', interrupted: '已中断', completed: '已完成',
    errored: '执行失败', shutdown: '已关闭', notFound: '未找到',
};

export function codexAgentStatus(status: unknown): string {
    return typeof status === 'string' ? statuses[status] ?? status : '状态待更新';
}

export function codexToolPresentation(tool: ToolCall) {
    const data = { ...object(tool.input), ...object(tool.result) };
    const states = object(data.agentsStates);
    const ids = new Set<string>([
        ...(Array.isArray(data.receiverThreadIds) ? data.receiverThreadIds.filter((id: unknown): id is string => typeof id === 'string') : []),
        ...Object.keys(states),
        ...(typeof data.agentThreadId === 'string' ? [data.agentThreadId] : []),
    ]);
    const agents = [...ids].map(id => {
        const state = object(states[id]);
        const activityStatus: Record<string, string> = { started: 'running', interacted: 'running', interrupted: 'interrupted', completed: 'completed' };
        const status = text(state.status) || activityStatus[text(data.kind)];
        return { id, label: text(data.agentPath) || id, status: codexAgentStatus(status),
            failed: ['errored', 'notFound'].includes(status), message: text(state.message) };
    });
    const plan = (Array.isArray(data.plan) ? data.plan : []).flatMap((entry: unknown) => {
        const step = object(entry);
        return typeof step.step === 'string' ? [{ text: step.step, status: text(step.status) }] : [];
    });
    const action = object(data.action);
    const queries = Array.isArray(action.queries) ? action.queries.filter((q: unknown): q is string => typeof q === 'string') : [];
    const query = text(data.query) || text(action.query) || queries.join(' · ') || text(action.pattern) || text(action.url);
    const sources = (Array.isArray(data.results) ? data.results : []).flatMap((entry: unknown) => {
        const source = object(entry);
        const url = text(source.url);
        try {
            const parsed = new URL(url);
            if (!['https:', 'http:'].includes(parsed.protocol) || parsed.username || parsed.password) return [];
            return [{ url, title: text(source.title) || parsed.hostname, snippet: text(source.snippet) }];
        } catch { return []; }
    }).slice(0, 20);
    return { operation: operations[text(data.tool)] ?? text(data.tool), prompt: text(data.prompt),
        model: [text(data.model), text(data.reasoningEffort)].filter(Boolean).join(' · '),
        failed: data.status === 'failed', agents, plan, explanation: text(data.explanation), query, sources };
}
