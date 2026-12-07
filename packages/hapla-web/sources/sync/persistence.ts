import { MMKV } from 'react-native-mmkv';
import { Settings, settingsDefaults, settingsParse, SettingsSchema } from './settings';
import { LocalSettings, localSettingsDefaults, localSettingsParse } from './localSettings';
import { Profile, profileDefaults, profileParse } from './profile';
import type { AgentDefaultProfile } from './agentDefaults';
import type { PermissionModeKey } from '@/components/PermissionModeSelector';
import { CodexPreferencesSchema, type CodexPreferences } from './codexPreferences';

export function loadSessionCodexPreferences(): Record<string, CodexPreferences> {
    try { return Object.fromEntries(Object.entries(JSON.parse(mmkv.getString('session-codex-preferences') || '{}')).flatMap(([id, value]) => {
            const result = CodexPreferencesSchema.safeParse(value); return result.success ? [[id, result.data]] : [];
        }));
    } catch { return {}; }
}
export function saveSessionCodexPreferences(preferences: Record<string, CodexPreferences>) { mmkv.set('session-codex-preferences', JSON.stringify(preferences)); }

const mmkv = new MMKV();
const NEW_SESSION_DRAFT_KEY = 'new-session-draft-v1';

export type NewSessionAgentType = 'claude' | 'codex' | 'antigravity';
export type NewSessionSessionType = 'simple' | 'worktree';

export type NewSessionAcpDraft = { scope: string; values: Record<string, string | boolean>; modeId?: string };

export interface NewSessionDraft {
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
    agentProfiles?: Partial<Record<NewSessionAgentType, AgentDefaultProfile>>;
    updatedAt: number;
}

export function loadSettings(): { settings: Settings, version: number | null } {
    const settings = mmkv.getString('settings');
    if (settings) {
        try {
            const parsed = JSON.parse(settings);
            return { settings: settingsParse(parsed.settings), version: parsed.version };
        } catch (e) {
            console.error('Failed to parse settings', e);
            return { settings: { ...settingsDefaults }, version: null };
        }
    }
    return { settings: { ...settingsDefaults }, version: null };
}

export function saveSettings(settings: Settings, version: number) {
    mmkv.set('settings', JSON.stringify({ settings, version }));
}

export function loadPendingSettings(): Partial<Settings> {
    const pending = mmkv.getString('pending-settings');
    if (pending) {
        try {
            const parsed = JSON.parse(pending);
            return SettingsSchema.partial().parse(parsed);
        } catch (e) {
            console.error('Failed to parse pending settings', e);
            return {};
        }
    }
    return {};
}

export function savePendingSettings(settings: Partial<Settings>) {
    mmkv.set('pending-settings', JSON.stringify(settings));
}

export function loadLocalSettings(): LocalSettings {
    const localSettings = mmkv.getString('local-settings');
    if (localSettings) {
        try {
            const parsed = JSON.parse(localSettings);
            return localSettingsParse(parsed);
        } catch (e) {
            console.error('Failed to parse local settings', e);
            return { ...localSettingsDefaults };
        }
    }
    return { ...localSettingsDefaults };
}

export function saveLocalSettings(settings: LocalSettings) {
    mmkv.set('local-settings', JSON.stringify(settings));
}

export function loadThemePreference(): 'light' | 'dark' | 'adaptive' {
    const localSettings = mmkv.getString('local-settings');
    if (localSettings) {
        try {
            const parsed = JSON.parse(localSettings);
            const settings = localSettingsParse(parsed);
            return settings.themePreference;
        } catch (e) {
            console.error('Failed to parse local settings for theme preference', e);
            return localSettingsDefaults.themePreference;
        }
    }
    return localSettingsDefaults.themePreference;
}

export function loadSessionDrafts(): Record<string, string> {
    const drafts = mmkv.getString('session-drafts');
    if (drafts) {
        try {
            return JSON.parse(drafts);
        } catch (e) {
            console.error('Failed to parse session drafts', e);
            return {};
        }
    }
    return {};
}

export function saveSessionDrafts(drafts: Record<string, string>) {
    mmkv.set('session-drafts', JSON.stringify(drafts));
}

export function loadNewSessionDraft(): NewSessionDraft | null {
    const raw = mmkv.getString(NEW_SESSION_DRAFT_KEY);
    if (!raw) {
        return null;
    }
    try {
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== 'object') {
            return null;
        }

        const input = typeof parsed.input === 'string' ? parsed.input : '';
        const selectedMachineId = typeof parsed.selectedMachineId === 'string' ? parsed.selectedMachineId : null;
        const selectedPath = typeof parsed.selectedPath === 'string' ? parsed.selectedPath : null;
        const agentType: NewSessionAgentType = parsed.agentType === 'antigravity' ? 'antigravity' : parsed.agentType === 'claude' ? 'claude' : 'codex';
        const permissionMode: PermissionModeKey = typeof parsed.permissionMode === 'string'
            ? parsed.permissionMode
            : 'yolo';
        const modelMode: string = typeof parsed.modelMode === 'string' ? parsed.modelMode : 'default';
        const effortLevel: string = typeof parsed.effortLevel === 'string' ? parsed.effortLevel : 'default';
        const sessionType: NewSessionSessionType = parsed.sessionType === 'worktree' ? 'worktree' : 'simple';
        const worktreeKey = typeof parsed.worktreeKey === 'string' ? parsed.worktreeKey : null;
        const environmentVariables = parsed.environmentVariables && typeof parsed.environmentVariables === 'object'
            ? Object.fromEntries(Object.keys(parsed.environmentVariables)
                .filter((key) => typeof key === 'string')
                .map((key) => [key, '']))
            : {};
        const acpDraft = parsed.acpDraft && typeof parsed.acpDraft.scope === 'string' && parsed.acpDraft.values && typeof parsed.acpDraft.values === 'object'
            ? { scope: parsed.acpDraft.scope, values: Object.fromEntries(Object.entries(parsed.acpDraft.values).filter(([, value]) => typeof value === 'string' || typeof value === 'boolean')) as Record<string, string | boolean>, modeId: typeof parsed.acpDraft.modeId === 'string' ? parsed.acpDraft.modeId : undefined } : undefined;
        const agentProfiles: Partial<Record<NewSessionAgentType, AgentDefaultProfile>> = {};
        for (const key of ['codex', 'claude', 'antigravity'] as const) {
            const value = parsed.agentProfiles?.[key];
            if (value && typeof value.model === 'string' && typeof value.effort === 'string' && typeof value.permission === 'string') {
                const preferences = CodexPreferencesSchema.safeParse(value.preferences ?? {});
                agentProfiles[key] = { model: value.model, effort: value.effort, permission: value.permission, preferences: preferences.success ? preferences.data : undefined };
            }
        }
        const updatedAt = typeof parsed.updatedAt === 'number' ? parsed.updatedAt : Date.now();

        return {
            input,
            selectedMachineId,
            selectedPath,
            agentType,
            permissionMode,
            modelMode,
            effortLevel,
            sessionType,
            worktreeKey,
            environmentVariables,
            acpDraft,
            agentProfiles,
            updatedAt,
        };
    } catch (e) {
        console.error('Failed to parse new session draft', e);
        return null;
    }
}

export function saveNewSessionDraft(draft: NewSessionDraft) {
    mmkv.set(NEW_SESSION_DRAFT_KEY, JSON.stringify(draft));
}

export function clearNewSessionDraft() {
    mmkv.delete(NEW_SESSION_DRAFT_KEY);
}

export function loadSessionPermissionModes(): Record<string, string> {
    const modes = mmkv.getString('session-permission-modes');
    if (modes) {
        try {
            return JSON.parse(modes);
        } catch (e) {
            console.error('Failed to parse session permission modes', e);
            return {};
        }
    }
    return {};
}

export function saveSessionPermissionModes(modes: Record<string, string>) {
    mmkv.set('session-permission-modes', JSON.stringify(modes));
}

function loadSessionStringMap(key: string, label: string): Record<string, string> {
    const value = mmkv.getString(key);
    if (!value) return {};
    try {
        const parsed = JSON.parse(value);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
        return Object.fromEntries(
            Object.entries(parsed).filter((entry): entry is [string, string] => typeof entry[1] === 'string'),
        );
    } catch (e) {
        console.error(`Failed to parse ${label}`, e);
        return {};
    }
}

export function loadSessionModelModes(): Record<string, string> {
    return loadSessionStringMap('session-model-modes', 'session model modes');
}

export function saveSessionModelModes(modes: Record<string, string>) {
    mmkv.set('session-model-modes', JSON.stringify(modes));
}

export function loadSessionEffortLevels(): Record<string, string> {
    return loadSessionStringMap('session-effort-levels', 'session effort levels');
}

export function saveSessionEffortLevels(levels: Record<string, string>) {
    mmkv.set('session-effort-levels', JSON.stringify(levels));
}

export function loadProfile(): Profile {
    const profile = mmkv.getString('profile');
    if (profile) {
        try {
            const parsed = JSON.parse(profile);
            return profileParse(parsed);
        } catch (e) {
            console.error('Failed to parse profile', e);
            return { ...profileDefaults };
        }
    }
    return { ...profileDefaults };
}

export function saveProfile(profile: Profile) {
    mmkv.set('profile', JSON.stringify(profile));
}

// Simple temporary text storage for passing large strings between screens
export function storeTempText(content: string): string {
    const id = `temp_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
    mmkv.set(`temp_text_${id}`, content);
    return id;
}

export function retrieveTempText(id: string): string | null {
    const content = mmkv.getString(`temp_text_${id}`);
    if (content) {
        // Auto-delete after retrieval
        mmkv.delete(`temp_text_${id}`);
        return content;
    }
    return null;
}

export function clearPersistence() {
    mmkv.clearAll();
}

/** Only encrypted message bodies; namespace includes server and account identity. */
export function loadEncryptedOutbox(namespace: string): string | undefined { return mmkv.getString(`outbox:${namespace}`); }
export function saveEncryptedOutbox(namespace: string, value: string): void { mmkv.set(`outbox:${namespace}`, value); }
