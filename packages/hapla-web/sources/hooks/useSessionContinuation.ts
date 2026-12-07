import * as React from 'react';
import { machineResumeSession } from '@/sync/ops';
import { storage, useAllMachines } from '@/sync/storage';
import type { Session } from '@/sync/storageTypes';
import { sync } from '@/sync/sync';
import { prepareSessionForSend, resolveContinuationMachines, type SessionContinuationOptions } from '@/utils/sessionContinuation';
import { latestAcpRuntime } from '@/components/agentSettingsProvider';

export function useSessionContinuation(session: Session | null) {
    const machines = useAllMachines({ includeOffline: true });
    const continuationMachines = session ? resolveContinuationMachines(session, machines) : [];
    const machine = continuationMachines[0] ?? null;
    const current = React.useRef({ session, machine, continuationMachines, machines });
    current.current = { session, machine, continuationMachines, machines };

    return React.useCallback(async (options?: SessionContinuationOptions) => {
        const latest = current.current;
        if (!latest.session) {
            throw new Error('Conversation is not available');
        }
        // Legacy rows are grouped once while their encrypted relationship is
        // available in the browser. Every replacement runtime then inherits a
        // durable server-side conversation id.
        await sync.flushSessionConfiguration(latest.session.id);
        // An old link may outlive several native resumes and sleeps. Restore the
        // latest native snapshot, including YOLO, rather than the first process.
        const runtime = latestAcpRuntime(latest.session, storage.getState().sessions) ?? latest.session;
        const identity = await sync.ensureConversationIdentity(runtime.id);
        const session = runtime.conversationId === identity.conversationId ? runtime : { ...runtime, conversationId: identity.conversationId };
        const owner = resolveContinuationMachines(session, latest.machines)[0] ?? latest.machine;
        return prepareSessionForSend(session, owner, session.presence === 'online', {
            // An acknowledgement timeout does not prove the selected daemon
            // failed to resume. Retrying on another daemon can create a second
            // writer for the same thread. The next user retry reuses this owner.
            resumeSession: machineResumeSession,
            refreshSessions: () => sync.refreshSessions(),
            getSession: (sessionId) => storage.getState().sessions[sessionId],
            // Configuration is owned by the stable root, not copied from a stale device snapshot.
            copySessionSettings: () => {},
            wait: (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds)),
        }, options);
    }, []);
}
