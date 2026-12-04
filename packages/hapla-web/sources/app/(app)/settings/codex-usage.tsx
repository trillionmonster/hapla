import * as React from 'react';
import { ActivityIndicator } from 'react-native';

const CodexUsageSettings = React.lazy(() => import('@/components/CodexUsageSettings'));

export default function CodexUsageRoute() {
    return <React.Suspense fallback={<ActivityIndicator accessibilityLabel="正在打开 Codex 额度" />}><CodexUsageSettings /></React.Suspense>;
}
