import * as React from 'react';
import { ActivityIndicator } from 'react-native';

const Settings = React.lazy(() => import('@/components/CliSkillsSettings'));

export default function SkillsRoute() {
    return <React.Suspense fallback={<ActivityIndicator />}><Settings /></React.Suspense>;
}
