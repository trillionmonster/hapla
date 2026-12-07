import { expect, it } from 'vitest';
import { sessionDeliveryModes, sessionInputMethod, sessionInputQueue, sessionSideChats } from './sessionInputCapabilities';
it('exposes four shared modes only after the installed ACP adapter confirms its implementation', () => {
    const session: any = { metadata: { flavor: 'antigravity', acp: { capabilities: { sessionCapabilities: { fork: {} } } } } };
    expect(sessionDeliveryModes(session)).toEqual(['steer', 'queue']);
    session.metadata.acp.inputCapabilities = { queue: true, replace: true, sideChats: false };
    expect(sessionDeliveryModes(session)).toEqual(['steer', 'queue', 'replace']);
    session.metadata.acp.inputCapabilities.sideChats = true;
    expect(sessionDeliveryModes(session)).toEqual(['steer', 'queue', 'btw', 'replace']);
});
it('keeps queue and side-chat state and RPCs scoped to their provider', () => {
    const session: any = { metadata: { flavor: 'antigravity' }, agentState: { acpInputs: { items: ['acp'] }, codexInputs: { items: ['codex'] }, acpSideChats: ['side-acp'], codexSideChats: ['side-codex'] } };
    expect(sessionInputQueue(session)?.items).toEqual(['acp']); expect(sessionSideChats(session)).toEqual(['side-acp']);
    expect(sessionInputMethod(session, 'side-send')).toBe('acp-side-send');
    session.metadata.flavor = 'codex';
    expect(sessionInputQueue(session)?.items).toEqual(['codex']); expect(sessionSideChats(session)).toEqual(['side-codex']);
    expect(sessionInputMethod(session, 'queue')).toBe('codex-queue');
});
