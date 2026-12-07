import * as React from 'react';
import { Modal } from '@/modal';
import { sessionKill } from '@/sync/ops';
import { storage, useLocalSetting } from '@/sync/storage';
import { latestAcpRuntime } from '@/components/agentSettingsProvider';
import { Session } from '@/sync/storageTypes';
import { t } from '@/text';
import { copySessionMetadataToClipboard, copySessionMetadataAndLogsToClipboard } from '@/utils/copySessionMetadataToClipboard';
import { useRouter } from 'expo-router';
import { useSession } from '@/sync/storage';
import { useDeleteConversationAction } from './useDeleteConversationAction';

export interface SessionActionItem {
    id: string;
    label: string;
    icon: string;
    onPress: () => void;
    destructive?: boolean;
}

interface UseSessionQuickActionsOptions {
    /** Retained for source compatibility; sessions are no longer manually archived. */
    onAfterArchive?: () => void;
    onAfterDelete?: () => void;
    onAfterCopySessionMetadata?: () => void;
}

export function useSessionQuickActions(
    session: Session | null | undefined,
    options: UseSessionQuickActionsOptions = {},
) {
    const {
        onAfterCopySessionMetadata,
        onAfterDelete,
    } = options;
    const router = useRouter();
    const devModeEnabled = useLocalSetting('devModeEnabled');
    const { deleting, requestDelete } = useDeleteConversationAction(session, { onAfterDelete });
    const activeAcp = storage(state => latestAcpRuntime(session ?? undefined, state.sessions, true));
    const runtime = activeAcp ?? session;

    const sleeping = React.useRef(false);
    const sleepSession = React.useCallback(() => {
        if (!runtime || sleeping.current) return;
        if ((runtime.metadata?.acp?.queuedCount ?? 0) > 0) {
            Modal.alert('暂不能休眠', '还有排队消息，请等待处理完成后再休眠。'); return;
        }
        sleeping.current = true;
        void (async () => {
            try {
                const result = await sessionKill(runtime.id);
                if (!result.success) throw new Error(result.message || '休眠失败，请重试');
                router.replace('/');
            } catch (error) {
                Modal.alert('休眠失败', error instanceof Error ? error.message : '请重试');
            } finally { sleeping.current = false; }
        })();
    }, [router, runtime]);

    const openDetails = React.useCallback(() => {
        if (!session) return;
        router.push(`/session/${session.id}/info`);
    }, [router, session]);

    const copySessionMetadata = React.useCallback(() => {
        if (!session) return;
        void (async () => {
            const copied = await copySessionMetadataToClipboard(session);
            if (copied) {
                onAfterCopySessionMetadata?.();
            }
        })();
    }, [onAfterCopySessionMetadata, session]);

    const copySessionMetadataAndLogs = React.useCallback(() => {
        if (!session) return;
        void (async () => {
            const copied = await copySessionMetadataAndLogsToClipboard(session);
            if (copied) {
                onAfterCopySessionMetadata?.();
            }
        })();
    }, [onAfterCopySessionMetadata, session]);

    const canCopySessionMetadata = __DEV__ || devModeEnabled;

    const actionItems = React.useMemo<SessionActionItem[]>(() => {
        if (!session) return [];
        const items: SessionActionItem[] = [
            { id: 'details', icon: 'information-circle-outline', label: t('profile.details'), onPress: openDetails },
        ];

        const capabilities = runtime?.metadata?.acp?.capabilities as { loadSession?: boolean; sessionCapabilities?: { resume?: unknown } } | undefined;
        const resumableAcp = runtime?.metadata?.flavor === 'antigravity' && !runtime.metadata.acp?.closed && !!runtime.metadata.acp?.sessionId
            && (capabilities?.loadSession === true || capabilities?.sessionCapabilities?.resume != null);
        if (runtime?.active && (runtime.metadata?.flavor === 'codex' || resumableAcp)) {
            items.push({ id: 'sleep', icon: 'moon-outline', label: '休眠', onPress: sleepSession });
        }

        if (canCopySessionMetadata) {
            items.push({ id: 'copy-metadata', icon: 'bug-outline', label: t('sessionInfo.copyMetadata'), onPress: copySessionMetadata });
            items.push({ id: 'copy-metadata-and-logs', icon: 'document-text-outline', label: t('sessionInfo.copyMetadata') + ' & Client Logs', onPress: copySessionMetadataAndLogs });
        }

        items.push({
            id: 'delete',
            icon: 'trash-outline',
            label: t('sessionInfo.deleteSession'),
            onPress: requestDelete,
            destructive: true,
        });

        return items;
    }, [
        canCopySessionMetadata,
        copySessionMetadata,
        copySessionMetadataAndLogs,
        openDetails,
        requestDelete,
        sleepSession,
        session,
        runtime,
    ]);

    const showActionAlert = React.useCallback(() => {
        const buttons: Array<{ text: string; onPress?: () => void; style?: 'cancel' | 'destructive' | 'default' }> = actionItems.map(item => ({
            text: item.label,
            onPress: item.onPress,
            style: item.destructive ? 'destructive' as const : undefined,
        }));
        buttons.push({ text: t('common.cancel'), style: 'cancel' });
        Modal.alert('Session', undefined, buttons);
    }, [actionItems]);

    return {
        actionItems,
        showActionAlert,
        canCopySessionMetadata,
        copySessionMetadata,
        copySessionMetadataAndLogs,
        openDetails,
        deleting,
    };
}

/**
 * Lightweight hook for list items that only have a sessionId.
 * Returns a long-press handler that shows the action alert on mobile.
 */
export function useSessionActionAlert(sessionId: string) {
    const session = useSession(sessionId);
    const { showActionAlert } = useSessionQuickActions(session, {});
    return session ? showActionAlert : undefined;
}
