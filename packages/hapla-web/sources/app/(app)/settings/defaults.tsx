import * as React from 'react';
import { ActivityIndicator } from 'react-native';

const Settings = React.lazy(() => import('@/components/NewSessionDefaultsSettings'));

export default function DefaultsRoute() {
    return <React.Suspense fallback={<ActivityIndicator />}><Settings /></React.Suspense>;
}
