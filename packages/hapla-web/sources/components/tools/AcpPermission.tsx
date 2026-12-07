import * as React from 'react';
import { Text, View, Pressable } from 'react-native';
import { useUnistyles } from 'react-native-unistyles';
import { apiSocket } from '@/sync/apiSocket';
import { useRequestSubmission } from '@/hooks/useRequestSubmission';

export function AcpPermission({ sessionId, permission, input }: { sessionId: string; permission: { id: string; status: 'pending' | 'submitting' | 'approved' | 'denied' | 'canceled' | 'expired' }; input: any }) {
    const { theme } = useUnistyles();
    const submission = useRequestSubmission(sessionId, permission.id, permission.status);
    const pending = permission.status === 'pending' && !submission.isBusy;
    const submit = (value: { optionId: string } | { cancel: true }) => { void submission.submit(() => apiSocket.sessionCommand(sessionId, 'acp-permission', { id: permission.id, ...value })); };
    return <View style={{ padding: 10, gap: 8 }}>
        <Text style={{ color: theme.colors.text, fontWeight: '600' }}>{input?.title ?? 'Antigravity permission'}</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {(input?.options ?? []).map((option: { optionId: string; name: string }) => <Pressable key={option.optionId} accessibilityRole="button" disabled={!pending} onPress={() => submit({ optionId: option.optionId })}
                style={{ minHeight: 44, padding: 12, borderRadius: 8, backgroundColor: theme.colors.surfaceHigh, opacity: pending ? 1 : 0.5 }}>
                <Text style={{ color: theme.colors.text }}>{option.name}</Text>
            </Pressable>)}
            <Pressable accessibilityRole="button" disabled={!pending} onPress={() => submit({ cancel: true })} style={{ minHeight: 44, padding: 12 }}><Text style={{ color: theme.colors.text }}>取消</Text></Pressable>
        </View>
        {permission.status !== 'pending' && <Text style={{ color: theme.colors.textSecondary }}>{permission.status}</Text>}
        {submission.error && <Text accessibilityRole="alert" style={{ color: theme.colors.textDestructive }}>{submission.error}</Text>}
    </View>;
}
