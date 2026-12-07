import { describe, expect, it } from 'vitest';
import { AcpPermissions } from './AcpPermissions';
import { AcpElicitation } from './AcpElicitation';
import { antigravityPermissionSetup } from './permissionMode';
import type { AgentState } from '@/api/types';
import type { ApiSessionClient } from '@/api/apiSession';

function session() {
    let state: AgentState = {};
    const handlers = new Map<string, (raw: unknown) => Promise<unknown>>();
    const client = { rpcHandlerManager: { registerHandler: (name: string, handler: (raw: unknown) => Promise<unknown>) => handlers.set(name, handler) }, updateAgentState: (change: (current: AgentState) => AgentState) => { state = change(state); } } as unknown as ApiSessionClient;
    return { client, handlers, state: () => state };
}
describe('ACP interactions', () => {
    it('auto-approves the exact native one-time option in YOLO without creating a prompt', async () => {
        const s = session(); const permissions = new AcpPermissions(s.client, 'yolo');
        await expect(permissions.request({ options: [
            { optionId: 'opaque always', name: 'Allow always', kind: 'allow_always' },
            { optionId: 'opaque once', name: 'Allow', kind: 'allow_once' },
        ] })).resolves.toEqual({ outcome: { outcome: 'selected', optionId: 'opaque once' } });
        expect(s.state().requests).toBeUndefined();
    });
    it('applies YOLO to pending approvals and can restore Default without restarting', async () => {
        const s = session(); const permissions = new AcpPermissions(s.client);
        const options = [{ optionId: 'native allowed', name: 'Allow', kind: 'allow_once' }];
        const first = permissions.request({ options });
        await permissions.setMode('yolo');
        await expect(first).resolves.toEqual({ outcome: { outcome: 'selected', optionId: 'native allowed' } });
        expect(Object.values(s.state().completedRequests!)[0].status).toBe('approved');
        await permissions.setMode('default');
        const second = permissions.request({ options });
        expect(Object.keys(s.state().requests!)).toHaveLength(1);
        await permissions.cancelAll(); await expect(second).resolves.toEqual({ outcome: { outcome: 'cancelled' } });
    });
    it('never invents an approval when the native agent only offers rejection', async () => {
        const s = session(); const permissions = new AcpPermissions(s.client, 'yolo');
        const pending = permissions.request({ options: [{ optionId: 'deny-only', name: 'Deny', kind: 'reject_once' }] });
        expect(Object.keys(s.state().requests!)).toHaveLength(1);
        await permissions.cancelAll(); await expect(pending).resolves.toEqual({ outcome: { outcome: 'cancelled' } });
    });
    it('makes native bypass flags revocable and restores the last confirmed permission policy', () => {
        expect(antigravityPermissionSetup(['--sandbox', '--dangerously-skip-permissions'])).toEqual({ args: ['--sandbox'], mode: 'yolo' });
        expect(antigravityPermissionSetup(['--dangerously-skip-permissions=true'], 'default')).toEqual({ args: [], mode: 'default' });
        expect(antigravityPermissionSetup([], 'yolo').mode).toBe('yolo');
        expect(antigravityPermissionSetup(['--dangerously-skip-permissions=false']).mode).toBe('default');
        expect(() => antigravityPermissionSetup(['--dangerously-skip-permissions=invalid'])).toThrow();
    });
    it('passes native permission IDs unchanged and rejects stale or invented decisions', async () => {
        const s = session(); const permissions = new AcpPermissions(s.client);
        const pending = permissions.request({ toolCall: { title: 'edit' }, options: [{ optionId: 'opaque allow #42', name: 'Allow', kind: 'allow_once' }] });
        const id = Object.keys(s.state().requests!)[0]; const reply = s.handlers.get('acp-permission')!;
        await expect(reply({ id, optionId: 'approved' })).rejects.toThrow('unavailable');
        await reply({ id, optionId: 'opaque allow #42' });
        await expect(pending).resolves.toEqual({ outcome: { outcome: 'selected', optionId: 'opaque allow #42' } });
        await expect(reply({ id, optionId: 'opaque allow #42' })).rejects.toThrow('no longer pending');
        expect(s.state().completedRequests![id].status).toBe('approved');
    });
    it('cancels native requests when a turn is stopped', async () => {
        const s = session(); const permissions = new AcpPermissions(s.client);
        const pending = permissions.request({ options: [{ optionId: 'deny', name: 'Deny', kind: 'reject_once' }] });
        await permissions.cancelAll(); await expect(pending).resolves.toEqual({ outcome: { outcome: 'cancelled' } }); expect(s.state().requests).toEqual({});
    });
    it('validates forms before resolving and retains invalid answers for retry', async () => {
        const s = session(); const forms = new AcpElicitation(s.client);
        const pending = forms.request({ mode: 'form', message: 'Choose', requestedSchema: { type: 'object', properties: { count: { type: 'integer', minimum: 1, maximum: 5 } }, required: ['count'] } });
        const id = Object.keys(s.state().requests!)[0]; const reply = s.handlers.get('acp-elicitation')!;
        await expect(reply({ id, action: 'accept', content: { count: 9 } })).rejects.toThrow('Invalid form'); expect(s.state().requests![id]).toBeDefined();
        await reply({ id, action: 'accept', content: { count: 3 } }); await expect(pending).resolves.toEqual({ action: 'accept', content: { count: 3 } });
    });
});
