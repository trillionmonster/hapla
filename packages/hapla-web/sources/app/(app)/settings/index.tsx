import * as React from 'react';
import { ActivityIndicator } from 'react-native';

const Settings = React.lazy(() => import('@/components/SettingsView').then(module => ({ default: module.SettingsView })));

export default function SettingsRoute() {
    return <React.Suspense fallback={<ActivityIndicator />}><Settings /></React.Suspense>;
}
