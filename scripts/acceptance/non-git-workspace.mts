import assert from 'node:assert/strict';
import { existsSync, mkdirSync, appendFileSync, writeFileSync, readFileSync, openSync } from 'node:fs';
import { randomBytes, randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { join } from 'node:path';
import { authGetToken } from '../../packages/hapla-cli/src/api/auth';
import { writeCredentialsLegacy, writeSettings } from '../../packages/hapla-cli/src/persistence';
import { decrypt } from '../../packages/hapla-cli/src/api/encryption';
import { git } from '../../packages/hapla-cli/src/modules/git/gitProcess';
import { WorkspaceCheckpoints } from '../../packages/hapla-cli/src/modules/git/checkpoints';
import { startResponsesFixture } from './fixtures/responses.mts';

assert(existsSync('/.dockerenv'), 'Acceptance must run inside Docker');
assert.equal(process.env.HAPLA_ACCEPTANCE_STACK, 'dev-hapla');
const api = process.env.HAPLA_SERVER_URL!;
assert.equal(new URL(api).hostname, 'server');
const origin = process.env.HAPLA_ACCEPTANCE_WEB_URL ?? 'http://web:8080';
const output = process.env.HAPLA_ACCEPTANCE_OUTPUT ?? '/repo/artifacts/non-git-checkpoints/browser';
mkdirSync(output, { recursive: true });
const log = (value: object) => {
    const line = JSON.stringify({ at: new Date().toISOString(), ...value });
    appendFileSync(join(output, 'actions.ndjson'), line + '\n'); console.log(line);
};
async function waitFor<T>(read: () => Promise<T>, ready: (value: T) => boolean, label: string): Promise<T> {
    const deadline = Date.now() + 60_000;
    do {
        const value = await read(); if (ready(value)) return value;
        await new Promise(resolve => setTimeout(resolve, 200));
    } while (Date.now() < deadline);
    throw new Error('Timed out: ' + label);
}
const observations: any[] = [];
const provider = await startResponsesFixture(value => { observations.push(value); log(value); });
assert(process.env.CODEX_HOME && process.env.HAPLA_HOME_DIR, 'Set unique synthetic account homes');
mkdirSync(process.env.CODEX_HOME, { recursive: true });
writeFileSync(join(process.env.CODEX_HOME, 'config.toml'), `model = "gpt-5.4"\nmodel_provider = "hapla_fixture"\n[model_providers.hapla_fixture]\nname = "Hapla local fixture"\nbase_url = "${provider.url}"\nwire_api = "responses"\nrequires_openai_auth = false\n`);
const secret = randomBytes(32); const token = await authGetToken(secret);
await writeCredentialsLegacy({ secret, token });
await writeSettings({ machineId: randomUUID(), machineIdConfirmedByServer: true });
const root = `/workspace/non-git-acceptance-${randomUUID().slice(0, 8)}`;
mkdirSync(root); writeFileSync(join(root, 'tracked.txt'), 'original\n');
const daemonOutput = openSync(join(output, 'daemon.log'), 'a');
const daemon = spawn(process.execPath, ['/repo/packages/hapla-cli/dist/index.mjs', 'daemon', 'start-sync'], {
    cwd: root, env: process.env, stdio: ['ignore', daemonOutput, daemonOutput],
});
process.once('exit', () => { daemon.kill('SIGTERM'); });
const pw = await import(process.env.HAPLA_PLAYWRIGHT_MODULE || '/opt/hapla-browser/node_modules/playwright/index.mjs');
const browser = await pw.chromium.launch({ headless: true, args: ['--no-sandbox'], ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}) });
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, locale: 'en-US', recordVideo: { dir: join(output, 'video') } });
await context.addInitScript(({ token, secret }) => localStorage.setItem('auth_credentials', JSON.stringify({ token, secret })), { token, secret: secret.toString('base64url') });
const page = await context.newPage(); page.setDefaultTimeout(30_000);
const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
const headers = { authorization: 'Bearer ' + token };
let sessionId = '';
async function runtime() {
    const response = await fetch(api + '/v1/sessions', { headers }); assert(response.ok);
    const record = (await response.json()).sessions.find((row: any) => row.id === sessionId);
    return {
        metadata: record?.metadata ? decrypt(secret, 'legacy', Buffer.from(record.metadata, 'base64')) as any : null,
        state: record?.agentState ? decrypt(secret, 'legacy', Buffer.from(record.agentState, 'base64')) as any : null,
    };
}
async function messages() {
    const response = await fetch(api + '/v3/sessions/' + sessionId + '/messages?limit=100', { headers }); assert(response.ok);
    return (await response.json()).messages.filter((row: any) => row.content?.t === 'encrypted')
        .map((row: any) => decrypt(secret, 'legacy', Buffer.from(row.content.c, 'base64')));
}
const settled = () => waitFor(runtime, value => value.state?.codexInputs?.receipts?.at(-1)?.status === 'completed', 'native turn completed');
async function send(text: string) {
    const previous = (await runtime()).state?.codexInputs?.receipts?.at(-1)?.id;
    await page.locator('[id^="hapla-composer-"] textarea').first().fill(text);
    await page.getByRole('button', { name: 'Send message', exact: true }).click();
    await waitFor(runtime, value => value.state?.codexInputs?.receipts?.at(-1)?.id !== previous && value.state?.codexInputs?.receipts?.at(-1)?.status === 'completed', text);
}
try {
    await waitFor(async () => (await fetch(api + '/v1/machines', { headers })).json(), data => (Array.isArray(data) ? data : data.machines ?? []).some((machine: any) => machine.active), 'synthetic executor online');
    await page.goto(origin + '/new');
    await page.getByRole('button', { name: '选择工作目录', exact: true }).click();
    await page.getByRole('textbox', { name: '目录路径', exact: true }).fill(root);
    await page.getByRole('button', { name: '使用此路径', exact: true }).click();
    await page.getByRole('textbox', { name: 'Session prompt', exact: true }).fill('HAPLA_FIXTURE_READ');
    await page.getByRole('button', { name: 'Start session', exact: true }).click();
    await page.waitForURL(/\/session\//); sessionId = new URL(page.url()).pathname.split('/').pop()!;
    const initial = await settled();
    assert.equal(initial.metadata.path, root);
    assert(observations.some(value => value.observedOriginal), 'real native file read in an ordinary folder');
    await page.getByRole('button', { name: 'Open session settings', exact: true }).click();
    await page.getByRole('combobox', { name: '执行权限', exact: true }).selectOption('yolo');
    await page.getByRole('button', { name: '关闭会话设置', exact: true }).click();
    await send('HAPLA_FIXTURE_EDIT');
    assert.equal(readFileSync(join(root, 'tracked.txt'), 'utf8'), 'fixture-native-edit\n');
    assert.equal(readFileSync(join(root, 'native-new.txt'), 'utf8'), 'fixture-new-file\n');
    assert.equal(existsSync(join(root, '.git')), false, 'no implicit git init');
    assert(!JSON.stringify(await messages()).includes('Checkpoint unavailable'), 'no automatic checkpoint warning');
    await page.screenshot({ path: join(output, 'ordinary-folder.png') });
    log({ passed: 'ordinary-folder-real-read-write-without-checkpoint-warning' });

    await git(root, ['init', '-b', 'main']);
    await send('AUDIT_AFTER_GIT_INIT');
    const after = await runtime();
    assert.equal(after.metadata.codexThreadId, initial.metadata.codexThreadId, 'same native conversation');
    const points = await new WorkspaceCheckpoints(root, after.metadata.conversationRootSessionId ?? sessionId).list();
    assert.equal(points.length, 1); assert.equal(points[0].status, 'complete'); assert.equal(points[0].head, null);
    log({ passed: 'same-conversation-enables-checkpoints-after-git-init' });

    writeFileSync(join(root, '.git/config'), '[invalid config');
    await send('AUDIT_BROKEN_REPOSITORY');
    const history = JSON.stringify(await messages());
    assert(history.includes('Checkpoint unavailable') && history.includes('bad config'), 'real Git error remains visible while the conversation continues');
    assert.equal(errors.length, 0, errors.join('\n'));
    await page.screenshot({ path: join(output, 'real-git-error.png') });
    log({ passed: 'real-git-failure-visible-and-conversation-continues' });
    writeFileSync(join(output, 'result.json'), JSON.stringify({ passed: true, ordinaryFolderReadWrite: true, noAutomaticWarning: true, noImplicitGitInit: true, initializedInSameThread: true, realGitErrorsVisible: true, errors }, null, 2));
} catch (error) {
    writeFileSync(join(output, 'failure-body.txt'), await page.locator('body').innerText());
    await page.screenshot({ path: join(output, 'failure.png') }).catch(() => {}); throw error;
} finally {
    await context.close(); await browser.close();
    const data = sessionId ? await runtime().catch(() => null) : null;
    if (typeof data?.metadata?.hostPid === 'number') try { process.kill(data.metadata.hostPid, 'SIGTERM'); } catch {}
    daemon.kill('SIGTERM'); await provider.close();
}
