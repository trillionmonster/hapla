import * as React from 'react';
import { Linking, Pressable, Text, View } from 'react-native';
import { useUnistyles } from 'react-native-unistyles';
import { codexToolPresentation } from '@/utils/codexToolPresentation';
import type { ToolViewProps } from './_all';

export const CodexProgressView = React.memo<ToolViewProps>(({ tool }) => {
    const { theme } = useUnistyles();
    const [expanded, setExpanded] = React.useState(false);
    const data = codexToolPresentation(tool);
    const body = { fontSize: theme.typography.label.fontSize, lineHeight: 21, color: theme.colors.text };
    const muted = { ...body, color: theme.colors.textSecondary };
    const copy = (value: string, secondary = false) => <Text selectable style={secondary ? muted : body}>{value}</Text>;
    return <View style={{ gap: 8, paddingVertical: 8 }}>
        {tool.name === 'CodexPlan' ? <>
            {!!data.explanation && copy(data.explanation, true)}
            {data.plan.map((step, i) => <View key={i} style={{ flexDirection: 'row', gap: 8 }}>
                <Text accessibilityLabel={step.status === 'completed' ? '已完成' : step.status === 'inProgress' ? '进行中' : '待开始'}
                    style={{ ...body, color: step.status === 'completed' ? theme.colors.success : theme.colors.textSecondary }}>
                    {step.status === 'completed' ? '✓' : step.status === 'inProgress' ? '◉' : '○'}
                </Text>
                <Text selectable style={{ ...body, flex: 1, textDecorationLine: step.status === 'completed' ? 'line-through' : 'none' }}>{step.text}</Text>
            </View>)}
        </> : tool.name === 'CodexWebSearch' ? <>
            {!!data.query && <Text numberOfLines={1} style={muted}>{data.query}</Text>}
            {(expanded ? data.sources : data.sources.slice(0, 3)).map((source, i) => <View key={`${source.url}:${i}`} style={{ gap: 3 }}>
                <Pressable accessibilityRole="link" onPress={() => { void Linking.openURL(source.url); }}>
                    <Text style={{ ...body, color: theme.colors.textLink }}>{source.title}</Text>
                </Pressable>
                {expanded && !!source.snippet && copy(source.snippet, true)}
            </View>)}
            {data.sources.length > 3 && <Pressable accessibilityRole="button" accessibilityState={{ expanded }} onPress={() => setExpanded(value => !value)} style={{ minHeight: 44, justifyContent: 'center' }}>
                <Text style={muted}>{expanded ? '收起来源' : `展开其余 ${data.sources.length - 3} 条来源`}</Text>
            </Pressable>}
        </> : <>
            {!!data.operation && copy(`${data.operation}${data.failed ? ' · 调用失败' : ''}`)}
            {!!data.model && copy(data.model, true)}
            {!!data.prompt && <>
                {copy(expanded || data.prompt.length <= 240 ? data.prompt : `${data.prompt.slice(0, 240)}…`)}
                {data.prompt.length > 240 && <Pressable accessibilityRole="button" accessibilityLabel={expanded ? '收起子任务' : '展开子任务'} onPress={() => setExpanded(value => !value)} style={{ minHeight: 44, justifyContent: 'center' }}>
                    <Text style={muted}>{expanded ? '收起子任务' : '展开子任务'}</Text>
                </Pressable>}
            </>}
            {data.agents.length > 0 && copy('本次返回的子 agent 状态', true)}
            {data.agents.map(agent => <View key={agent.id} style={{ gap: 4, borderLeftWidth: 2, borderLeftColor: theme.colors.divider, paddingLeft: 10 }}>
                <Text selectable style={{ ...body, color: agent.failed ? theme.colors.textDestructive : theme.colors.text }}>{agent.label} · {agent.status}</Text>
                {!!agent.message && copy(agent.message)}
            </View>)}
        </>}
    </View>;
});
