import * as React from 'react';
import { View, Text, Pressable, Switch } from 'react-native';
import { useUnistyles } from 'react-native-unistyles';
import { agentNames, type AgentSettingsProps } from './agentSettingsModel';
import { useAgentSettings } from './useAgentSettings';

export function AgentSettings(props: AgentSettingsProps) {
    const { theme } = useUnistyles();
    const settings = useAgentSettings(props);
    const [expanded, setExpanded] = React.useState<string | null>(null);
    const copy = { color: theme.colors.text, fontSize: 13 };
    return <View accessibilityLabel={`${agentNames[props.provider]} 设置`} style={{ padding: props.embedded ? 0 : 16, gap: 8 }}>
        {!props.embedded && <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}><Text style={copy}>{agentNames[props.provider]} 设置</Text>
            {props.onClose && <Pressable accessibilityRole="button" accessibilityLabel="关闭会话设置" onPress={props.onClose} style={{ minWidth: 44, minHeight: 44, justifyContent: 'center', alignItems: 'center' }}><Text style={copy}>×</Text></Pressable>}
        </View>}
        {!!settings.notice && <Text style={{ ...copy, color: theme.colors.textSecondary }}>{settings.notice}</Text>}
        {settings.fields.map(field => <View key={field.id}>
            {field.type === 'boolean' ? <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', minHeight: 44 }}><Text style={copy}>{field.label}</Text><Switch accessibilityLabel={field.label} value={field.value === true} disabled={settings.busy || field.disabled} onValueChange={value => void settings.change(field, value)} /></View>
                : <><Pressable accessibilityRole="button" accessibilityLabel={field.ariaLabel ?? field.label} accessibilityState={{ expanded: expanded === field.id, disabled: settings.busy || field.disabled }} disabled={settings.busy || field.disabled} onPress={() => setExpanded(expanded === field.id ? null : field.id)} style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', minHeight: 44, gap: 12 }}>
                    <Text style={copy}>{field.label}</Text><Text numberOfLines={1} style={{ ...copy, maxWidth: '60%', color: theme.colors.textSecondary }}>{field.options?.find(option => option.key === field.value)?.name} ▾</Text>
                </Pressable>
                {expanded === field.id && field.options?.map(option => <Pressable key={option.key} accessibilityRole="radio" accessibilityLabel={option.name} accessibilityState={{ checked: option.key === field.value, disabled: settings.busy || field.disabled || option.disabled }} disabled={settings.busy || field.disabled || option.disabled} onPress={() => { setExpanded(null); void settings.change(field, option.key); }} style={{ minHeight: 44, paddingHorizontal: 12, justifyContent: 'center' }}><Text style={copy}>{option.key === field.value ? '✓ ' : ''}{option.name}</Text></Pressable>)}</>}
        </View>)}
        {settings.commands.length > 0 && <Pressable accessibilityRole="button" onPress={() => setExpanded(expanded === 'commands' ? null : 'commands')} style={{ minHeight: 44, justifyContent: 'center' }}><Text style={copy}>命令 ▾</Text></Pressable>}
        {expanded === 'commands' && settings.commands.map(command => <Pressable key={command.name} accessibilityRole="button" accessibilityLabel={`/${command.name}: ${command.description}`} onPress={() => props.onCommand?.(`/${command.name} `)} style={{ minHeight: 44, justifyContent: 'center' }}><Text style={copy}>/{command.name} · {command.description}</Text></Pressable>)}
        {!!settings.error && props.onRetry && <Pressable accessibilityRole="button" onPress={props.onRetry}><Text style={copy}>重新读取配置</Text></Pressable>}
        {!!settings.error && <Text accessibilityRole="alert" style={{ ...copy, color: theme.colors.textDestructive }}>{settings.error}</Text>}
    </View>;
}
