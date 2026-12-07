import { beforeEach, expect, it, vi } from 'vitest';
const mock = vi.hoisted(() => ({ save: vi.fn() }));
vi.mock('@/sync/persistence', () => ({ loadNewSessionDraft: () => null, saveNewSessionDraft: mock.save }));
import { useNewSessionDraft } from './useNewSessionDraft';
beforeEach(() => { useNewSessionDraft.setState({ input: '', agentType: 'codex', agentProfiles: {}, acpDraft: undefined }); mock.save.mockClear(); });
it('restores each agent’s unsent configuration when switching back', () => {
    useNewSessionDraft.getState().rememberAgentProfile('codex', { model: 'gpt', effort: 'high', permission: 'read-only', preferences: { verbosity: 'high', collaborationMode: 'plan', serviceTier: 'fast' } });
    useNewSessionDraft.getState().setAgentType('antigravity');
    expect(useNewSessionDraft.getState().modelMode).toBe('default');
    useNewSessionDraft.getState().setAgentType('codex');
    expect(useNewSessionDraft.getState()).toMatchObject({ modelMode: 'gpt', effortLevel: 'high', permissionMode: 'read-only' });
    expect(mock.save.mock.lastCall?.[0].agentProfiles.codex.preferences.collaborationMode).toBe('plan');
});
it('clears configuration drafts after successful submission without retaining provider secrets', () => {
    useNewSessionDraft.getState().rememberAgentProfile('codex', { model: 'gpt', effort: 'high', permission: 'default' });
    useNewSessionDraft.getState().setAcpDraft({ scope: 'one', values: { 'opaque/model': 'native-model' } });
    useNewSessionDraft.getState().setEnvironmentVariables({ API_KEY: 'unsaved-secret' });
    expect(mock.save.mock.lastCall?.[0].environmentVariables.API_KEY).toBe('');
    useNewSessionDraft.getState().clearAgentProfiles();
    expect(mock.save.mock.lastCall?.[0]).toMatchObject({ agentProfiles: {}, acpDraft: undefined });
});
