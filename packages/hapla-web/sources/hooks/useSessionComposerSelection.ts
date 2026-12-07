import * as React from 'react';
import type { ComposerDelivery } from '@/components/CodexFollowupControls';

type Selection = { deliveryMode?: ComposerDelivery; sideChatId?: string; sidePanelOpen: boolean };
const empty: Selection = { sidePanelOpen: false };
// Responsive navigation can remount a session when crossing the sidebar breakpoint.
// Keep its input destination for this visit; a remount must not send a side draft to main.
const selections = new Map<string, Selection>();
const listeners = new Set<() => void>();

export function useSessionComposerSelection(sessionId: string, defaultMode: ComposerDelivery) {
    const subscribe = React.useCallback((listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; }, []);
    const snapshot = React.useCallback(() => selections.get(sessionId) ?? empty, [sessionId]);
    const value = React.useSyncExternalStore(subscribe, snapshot, snapshot);
    const update = React.useCallback(<K extends keyof Selection>(key: K, next: React.SetStateAction<Selection[K]>) => {
        const current = selections.get(sessionId) ?? { ...empty, deliveryMode: defaultMode };
        const result = typeof next === 'function' ? (next as (previous: Selection[K]) => Selection[K])(current[key]) : next;
        if (current[key] === result) return;
        selections.delete(sessionId);
        selections.set(sessionId, { ...current, [key]: result });
        if (selections.size > 100) selections.delete(selections.keys().next().value!);
        for (const listener of listeners) listener();
    }, [sessionId, defaultMode]);
    return {
        deliveryMode: value.deliveryMode ?? defaultMode,
        setDeliveryMode: React.useCallback((next: React.SetStateAction<ComposerDelivery>) => update('deliveryMode', previous => typeof next === 'function' ? next(previous ?? defaultMode) : next), [update, defaultMode]),
        sideChatId: value.sideChatId,
        setSideChatId: React.useCallback((next: React.SetStateAction<string | undefined>) => update('sideChatId', next), [update]),
        sidePanelOpen: value.sidePanelOpen,
        setSidePanelOpen: React.useCallback((next: React.SetStateAction<boolean>) => update('sidePanelOpen', next), [update]),
    };
}
