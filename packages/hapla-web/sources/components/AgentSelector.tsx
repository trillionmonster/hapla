import * as React from 'react';
import { Platform, Pressable, Text, View } from 'react-native';
import { useUnistyles } from 'react-native-unistyles';
import { agentNames, agentOrder, type AgentProvider } from './agentSettingsProvider';

export function AgentSelector(props: { value: AgentProvider; agents: readonly { key: AgentProvider }[]; onChange: (provider: AgentProvider) => void }) {
    const { theme } = useUnistyles();
    const text = Platform.OS === 'web' ? 'var(--colors-text)' : theme.colors.text;
    const muted = Platform.OS === 'web' ? 'var(--colors-text-secondary)' : theme.colors.textSecondary;
    return <View accessibilityRole="radiogroup" accessibilityLabel="选择 Agent" style={{ flexDirection: 'row', gap: 8, marginVertical: 8, borderBottomWidth: 1, borderBottomColor: Platform.OS === 'web' ? 'var(--colors-divider)' : theme.colors.divider }}>
        {[...props.agents].sort((a, b) => agentOrder.indexOf(a.key) - agentOrder.indexOf(b.key)).map(({ key }) => <Pressable key={key} accessibilityRole="radio" accessibilityLabel={agentNames[key]}
            accessibilityState={{ checked: props.value === key }} onPress={() => { if (props.value !== key) props.onChange(key); }}
            style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', minHeight: 44,
                paddingHorizontal: 12, borderBottomWidth: 2, borderBottomColor: props.value === key ? text : 'transparent',
                backgroundColor: 'transparent', opacity: pressed ? .7 : 1 })}>
            <Text style={{ fontSize: 13, color: props.value === key ? text : muted }} numberOfLines={1}>{agentNames[key]}</Text>
        </Pressable>)}
    </View>;
}
