/**
 * Zustand store for new session draft state, backed by MMKV.
 * Persists the user's last-used configuration (machine, path, agent, model, permissions, etc.)
 * so the new session screen restores the same defaults on next visit.
 */
import { create } from 'zustand';
import {
    loadNewSessionDraft,
    saveNewSessionDraft,
    type NewSessionDraft,
    type NewSessionAcpDraft,
    type NewSessionAgentType,
    type NewSessionSessionType,
} from '@/sync/persistence';
import type { AgentDefaultProfile } from '@/sync/agentDefaults';
import type { PermissionModeKey } from '@/components/PermissionModeSelector';

interface NewSessionDraftState {
    input: string;
    selectedMachineId: string | null;
    selectedPath: string | null;
    agentType: NewSessionAgentType;
    permissionMode: PermissionModeKey;
    modelMode: string;
    effortLevel: string;
    sessionType: NewSessionSessionType;
    worktreeKey: string | null;
    environmentVariables: Record<string, string>;
    acpDraft?: NewSessionAcpDraft;
    agentProfiles: Partial<Record<NewSessionAgentType, AgentDefaultProfile>>;
    rememberAgentProfile: (agent: NewSessionAgentType, profile: AgentDefaultProfile) => void;
    clearAgentProfiles: () => void;
    setAcpDraft: (draft: NewSessionAcpDraft | undefined) => void;

    setInput: (input: string) => void;
    setMachineId: (id: string | null) => void;
    setPath: (path: string | null) => void;
    setAgentType: (agent: NewSessionAgentType) => void;
    setPermissionMode: (mode: PermissionModeKey) => void;
    setModelMode: (mode: string) => void;
    setEffortLevel: (level: string) => void;
    setSessionType: (type: NewSessionSessionType) => void;
    setWorktreeKey: (key: string | null) => void;
    setEnvironmentVariables: (variables: Record<string, string>) => void;
}

function persist(state: NewSessionDraftState) {
    saveNewSessionDraft({
        input: state.input,
        selectedMachineId: state.selectedMachineId,
        selectedPath: state.selectedPath,
        agentType: state.agentType,
        permissionMode: state.permissionMode,
        modelMode: state.modelMode,
        effortLevel: state.effortLevel,
        sessionType: state.sessionType,
        worktreeKey: state.worktreeKey,
        // Preserve variable names for convenience without writing API keys or
        // other secret values to browser storage.
        environmentVariables: Object.fromEntries(
            Object.keys(state.environmentVariables).map((key) => [key, '']),
        ),
        acpDraft: state.acpDraft,
        agentProfiles: state.agentProfiles,
        updatedAt: Date.now(),
    });
}

function defaultPermissionModeForAgent(agent: NewSessionAgentType): PermissionModeKey {
    return agent === 'codex' ? 'yolo' : 'default';
}

function defaultModelModeForAgent(agent: NewSessionAgentType): string {
    return 'default';
}

const initial = loadNewSessionDraft();

export const useNewSessionDraft = create<NewSessionDraftState>()((set, get) => ({
    input: initial?.input ?? '',
    acpDraft: initial?.acpDraft,
    agentProfiles: initial?.agentProfiles ?? {},
    rememberAgentProfile: (agent, profile) => { set({ agentProfiles: { ...get().agentProfiles, [agent]: profile } }); persist(get()); },
    clearAgentProfiles: () => { set({ agentProfiles: {}, acpDraft: undefined }); persist(get()); },
    setAcpDraft: (acpDraft) => { set({ acpDraft }); persist(get()); },
    selectedMachineId: initial?.selectedMachineId ?? null,
    selectedPath: initial?.selectedPath ?? null,
    agentType: initial?.agentType ?? 'codex',
    permissionMode: initial?.permissionMode ?? 'yolo',
    modelMode: initial?.modelMode ?? 'default',
    effortLevel: initial?.effortLevel ?? 'default',
    sessionType: initial?.sessionType ?? 'simple',
    worktreeKey: initial?.worktreeKey ?? null,
    environmentVariables: initial?.environmentVariables ?? {},

    setInput: (input) => { set({ input }); persist(get()); },
    setMachineId: (id) => { set({ selectedMachineId: id, selectedPath: null, worktreeKey: null }); persist(get()); },
    setPath: (path) => { set({ selectedPath: path, worktreeKey: null }); persist(get()); },
    setAgentType: (agent) => {
        const profile = get().agentProfiles[agent];
        set({
            agentType: agent,
            permissionMode: profile?.permission ?? defaultPermissionModeForAgent(agent),
            modelMode: profile?.model ?? defaultModelModeForAgent(agent),
            effortLevel: profile?.effort ?? 'default',
        });
        persist(get());
    },
    setPermissionMode: (mode) => { set({ permissionMode: mode }); persist(get()); },
    setModelMode: (mode) => { set({ modelMode: mode }); persist(get()); },
    setEffortLevel: (level) => { set({ effortLevel: level }); persist(get()); },
    setSessionType: (type) => { set({ sessionType: type }); persist(get()); },
    setWorktreeKey: (key) => { set({ worktreeKey: key }); persist(get()); },
    setEnvironmentVariables: (variables) => { set({ environmentVariables: variables }); persist(get()); },
}));
