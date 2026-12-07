import { expect, it } from 'vitest';
import { settingsDefaults } from './settings';
import { resolveAgentDefaults } from './agentDefaults';

it('migrates legacy defaults only for their selected provider', () => {
    const settings = { ...settingsDefaults, newSessionDefaultModel: 'codex-model', newSessionDefaultEffort: 'high' };
    expect(resolveAgentDefaults('codex', settings)).toMatchObject({ model: 'codex-model', effort: 'high' });
    expect(resolveAgentDefaults('antigravity', settings)).toMatchObject({ model: 'default', effort: 'default', permission: 'default' });
    expect(resolveAgentDefaults('claude', settings)).toMatchObject({ model: 'default', effort: 'default' });
});
it('keeps native ACP choices separate from Codex configuration when switching default agents', () => {
    const settings = { ...settingsDefaults, agentConfigurationDefaults: {
        codex: { model: 'gpt', effort: 'high', permission: 'read-only', preferences: { verbosity: 'high' as const, collaborationMode: 'plan' as const, serviceTier: 'fast' } },
        antigravity: { model: 'default', effort: 'default', permission: 'default', acp: { values: { 'native-model': 'neon', thinking: 'low', fast: true }, modeId: 'plan' } },
    } };
    expect(resolveAgentDefaults('antigravity', settings).acp?.values['native-model']).toBe('neon');
    expect(resolveAgentDefaults('codex', settings).preferences).toMatchObject({ collaborationMode: 'plan', verbosity: 'high' });
    expect(resolveAgentDefaults('codex', settings).acp).toBeUndefined();
});
