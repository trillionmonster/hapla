import assert from 'node:assert/strict';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { CodexAppServerClient } from '../../packages/hapla-cli/src/codex/codexAppServerClient';
import { startResponsesFixture } from './fixtures/responses.mts';

assert(existsSync('/.dockerenv'), 'Run native acceptance inside Docker');
assert.equal(process.env.HAPLA_ACCEPTANCE_STACK, 'dev-hapla');
assert(process.env.CODEX_HOME?.startsWith('/tmp/'), 'Use a dedicated temporary native home');
assert(process.env.HAPLA_HOME_DIR?.startsWith('/tmp/'), 'Use a dedicated temporary Hapla home');
const output = process.env.HAPLA_ACCEPTANCE_OUTPUT ?? '/repo/artifacts/appserver-capabilities/native';
mkdirSync(output, { recursive: true });
const observations: any[] = [], events: any[] = [];
const provider = await startResponsesFixture(value => observations.push(value));
mkdirSync(process.env.CODEX_HOME!, { recursive: true });
writeFileSync(join(process.env.CODEX_HOME!, 'config.toml'), `model = "gpt-6-astra"\nmodel_provider = "hapla_fixture"\n[model_providers.hapla_fixture]\nname = "Hapla local fixture"\nbase_url = "${provider.url}"\nwire_api = "responses"\nrequires_openai_auth = false\n`);
const client = new CodexAppServerClient();
client.setEventHandler(event => events.push(event));
try {
    await client.connect();
    await client.startThread({ cwd: '/workspace', approvalPolicy: 'never', sandbox: 'read-only' });
    await client.sendTurnAndWait('AUDIT_NATIVE_BASE', { turnTimeoutMs: 20_000 });
    const threadId = client.threadId;
    await client.sendTurnContentAndWait([], { nativeOperation: { operation: 'review', target: { type: 'custom', instructions: 'Check the current changes for correctness.' } }, approvalPolicy: 'never', sandbox: 'read-only', turnTimeoutMs: 20_000 });
    assert(events.some(event => event.type === 'codex_item' && event.item?.type === 'enteredReviewMode'));
    assert(events.some(event => event.type === 'codex_item' && event.item?.type === 'exitedReviewMode'));
    await client.sendTurnContentAndWait([], { nativeOperation: { operation: 'compact' }, turnTimeoutMs: 20_000 });
    assert(events.some(event => event.type === 'codex_item' && event.item?.type === 'contextCompaction'));
    await client.sendTurnAndWait('AUDIT_NATIVE_CONTINUE', { turnTimeoutMs: 20_000 });
    assert.equal(client.threadId, threadId);
    assert.equal(client.turnId, null);
    assert.equal(client.effectiveConfiguration.permissionMode, 'read-only');
    const result = { passed: true, nativeRequests: observations.length, threadPreserved: true, permissions: 'read-only', lifecycle: events.filter(event => ['task_started', 'task_complete'].includes(event.type)).map(event => ({ type: event.type, turn: event.turn_id })) };
    writeFileSync(join(output, 'result.json'), JSON.stringify(result, null, 2));
    console.log(JSON.stringify(result));
} catch (error) {
    writeFileSync(join(output, 'failure.json'), JSON.stringify({ error: String(error), observations, events }, null, 2));
    throw error;
} finally { await client.disconnect(); await provider.close(); }
