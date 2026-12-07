import * as React from 'react';
import { Text, View, Pressable, TextInput, Switch } from 'react-native';
import { useUnistyles } from 'react-native-unistyles';
import { apiSocket } from '@/sync/apiSocket';
import { useRequestSubmission } from '@/hooks/useRequestSubmission';

export function AcpElicitation({ sessionId, permission, input }: { sessionId: string; permission: { id: string; status: 'pending' | 'submitting' | 'approved' | 'denied' | 'canceled' | 'expired' }; input: any }) {
    const { theme } = useUnistyles();
    const fields = Object.entries(input?.schema?.properties ?? {}) as Array<[string, any]>;
    const [values, setValues] = React.useState<Record<string, unknown>>(() => Object.fromEntries(fields.filter(([, field]) => field.default !== undefined || field.type === 'boolean').map(([id, field]) => [id, field.default ?? false])));
    const submission = useRequestSubmission(sessionId, permission.id, permission.status);
    const pending = permission.status === 'pending' && !submission.isBusy;
    const submit = (action: 'accept' | 'decline' | 'cancel') => {
        const content = { ...values };
        for (const [id, field] of fields) {
            if ((field.type === 'number' || field.type === 'integer') && typeof content[id] === 'string') {
                const value = (content[id] as string).trim();
                if (value) content[id] = Number(value); else delete content[id];
            }
        }
        void submission.submit(() => apiSocket.sessionCommand(sessionId, 'acp-elicitation', { id: permission.id, action, ...(action === 'accept' ? { content } : {}) }));
    };
    const set = (id: string, value: unknown) => setValues(current => { const next = { ...current }; if (value === undefined) delete next[id]; else next[id] = value; return next; });
    return <View style={{ padding: 10, gap: 10 }}>
        <Text style={{ color: theme.colors.text, fontWeight: '600' }}>Antigravity · {input?.title}</Text>
        {fields.map(([id, field]) => {
            const choices = field.oneOf ?? field.items?.anyOf ?? (field.enum ?? field.items?.enum)?.map((value: string, index: number) => ({ const: value, title: field.enumNames?.[index] ?? value }));
            return <View key={id} style={{ gap: 5 }}>
                <Text style={{ color: theme.colors.text }}>{field.title ?? id}{input?.schema?.required?.includes(id) ? ' *' : ''}</Text>
                {!!field.description && <Text style={{ color: theme.colors.textSecondary }}>{field.description}</Text>}
                {field.type === 'boolean' ? <Switch accessibilityLabel={field.title ?? id} disabled={!pending} value={values[id] === true} onValueChange={value => set(id, value)} />
                    : choices ? <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>{choices.map((choice: any) => {
                        const selected = field.type === 'array' ? (values[id] as string[] | undefined)?.includes(choice.const) : values[id] === choice.const;
                        return <Pressable key={choice.const} accessibilityRole={field.type === 'array' ? 'checkbox' : 'radio'} accessibilityLabel={choice.title} aria-checked={!!selected} accessibilityState={{ checked: !!selected }} disabled={!pending}
                            onPress={() => set(id, field.type === 'array' ? selected ? (values[id] as string[]).filter(value => value !== choice.const) : [...((values[id] as string[] | undefined) ?? []), choice.const] : choice.const)} style={{ minHeight: 44, padding: 12, borderWidth: 1, borderColor: selected ? theme.colors.text : theme.colors.divider, borderRadius: 8 }}>
                            <Text style={{ color: theme.colors.text }}>{choice.title}</Text>
                        </Pressable>;
                    })}</View>
                    : <TextInput accessibilityLabel={field.title ?? id} editable={pending} value={values[id] === undefined ? '' : String(values[id])}
                        onChangeText={value => set(id, value)}
                        style={{ minHeight: 44, padding: 10, borderWidth: 1, borderColor: theme.colors.divider, borderRadius: 8, color: theme.colors.text }} />}
            </View>;
        })}
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>{(['accept', 'decline', 'cancel'] as const).map(action => <Pressable key={action} accessibilityRole="button" disabled={!pending} onPress={() => submit(action)} style={{ minHeight: 44, padding: 12, backgroundColor: theme.colors.surfaceHigh, borderRadius: 8, opacity: pending ? 1 : 0.5 }}>
            <Text style={{ color: theme.colors.text }}>{action === 'accept' ? '提交回答' : action === 'decline' ? '拒绝回答' : '取消问题'}</Text>
        </Pressable>)}</View>
        {submission.error && <Text accessibilityRole="alert" style={{ color: theme.colors.textDestructive }}>{submission.error}，请检查必填项与格式。</Text>}
    </View>;
}
