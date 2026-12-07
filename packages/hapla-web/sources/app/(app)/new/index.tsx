import * as React from 'react';
import { ActivityIndicator, View } from 'react-native';
const NewSessionScreen = React.lazy(() => import('@/components/NewSessionScreen'));

export default function NewSessionRoute() {
    return <React.Suspense fallback={<View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}><ActivityIndicator /></View>}>
        <NewSessionScreen />
    </React.Suspense>;
}
