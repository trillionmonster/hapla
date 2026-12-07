import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, appendFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { authGetToken } from '../../packages/hapla-cli/src/api/auth';
import { ApiClient } from '../../packages/hapla-cli/src/api/api';
import { CodexInputQueue } from '../../packages/hapla-cli/src/codex/codexInputQueue';

assert(existsSync('/.dockerenv'), 'Run inside Docker');
assert.equal(process.env.HAPLA_ACCEPTANCE_STACK, 'dev-hapla');
assert.equal(new URL(process.env.HAPLA_SERVER_URL!).hostname, 'server');
const profile = process.env.PROFILE ?? 'desktop';
const legacyQueue = process.env.HAPLA_STYLE_LEGACY_QUEUE === '1';
const output = process.env.HAPLA_ACCEPTANCE_OUTPUT ?? `/repo/artifacts/conversation-style/${profile}`;
mkdirSync(output, { recursive: true });
const log = (value: object) => { const line = JSON.stringify({ at: new Date().toISOString(), ...value }); appendFileSync(join(output, 'actions.ndjson'), line + '\n'); console.log(line); };
const secret = randomBytes(32), token = await authGetToken(secret);
const api = await ApiClient.create({ token, encryption: { type: 'legacy', secret } });
const work = `/workspace/style-acceptance-${randomUUID().slice(0, 8)}`; mkdirSync(work);
const file = join(work, 'queue.json');
const original = new CodexInputQueue<string>(String, file);
original.push('上次重启前的账号验证问题', 'default', 'old-a'); await original.waitForMessagesAndGetAsString();
const restarted = new CodexInputQueue<string>(String, file);
restarted.push('上次重启前的凭据复制请求', 'default', 'old-b'); restarted.start('old-b'); await restarted.waitForMessagesAndGetAsString();
const queue = new CodexInputQueue<string>(String, file);
queue.push('正常排队的下一轮问题', 'default', 'next');
const machineId = randomUUID();
const machineRecord = await api.getOrCreateMachine({ machineId, metadata: { host: 'dev-hapla', platform: 'linux', happyCliVersion: '1.1.7', homeDir: '/home/node', happyHomeDir: work, happyLibDir: '/repo/packages/hapla-cli', cliAvailability: { codex: true, claude: false, detectedAt: Date.now() } } });
const machine = api.machineSyncClient(machineRecord);
machine.connect();
const record = await api.getOrCreateSession({ tag: randomUUID(), metadata: { name: '会话页面样式验收', path: work, host: 'dev-hapla', homeDir: '/home/node', version: '1.1.7', os: 'linux', flavor: 'codex', machineId } as any, state: { codexInputs: queue.snapshot() } as any });
assert(record); const session = api.sessionSyncClient(record);
const delivered: string[] = [];
const publish = () => session.updateAgentState(state => ({ ...state, codexInputs: { ...queue.snapshot(), items: queue.snapshot().items.map(item => legacyQueue ? { ...item, recoveryRequired: undefined } : item) }, codexRuntime: {
    epoch: 'style-fixture', epochStartedAt: Date.now(), updatedAt: Date.now(), seq: 1,
    threadId: 'style-thread', turnId: null, startId: null, runtime: 'idle', turn: 'completed',
    activity: null, interrupt: 'none', pendingRequests: {},
} }));
publish();
session.rpcHandlerManager.registerHandler('codex-queue', async (params: any) => {
    if (params.action === 'remove') queue.remove(params.id, params.revision);
    else if (params.action === 'start' || params.action === 'inject') {
        if (legacyQueue && params.action === 'start') assert.equal(params.id, 'next', 'Legacy worker receives only the selected ordinary input');
        queue.start(params.id); const input = await queue.waitForMessagesAndGetAsString();
        assert(input); delivered.push(input.id); queue.acknowledge(input.id);
    } else throw new Error('Unexpected acceptance action');
    publish(); return queue.snapshot();
});
const heartbeat = setInterval(() => session.keepAlive(false, 'remote'), 2000);
session.keepAlive(false, 'remote');
const machineDeadline = Date.now() + 30_000;
while (true) {
    const response = await fetch(process.env.HAPLA_SERVER_URL + '/v1/machines', { headers: { authorization: 'Bearer ' + token } });
    const data = await response.json();
    if ((Array.isArray(data) ? data : data.machines ?? []).some((row: any) => row.id === machineId && row.active)) break;
    assert(Date.now() < machineDeadline, 'Synthetic development worker online');
    await new Promise(resolve => setTimeout(resolve, 100));
}
let stamp = Date.now() - 60_000;
const emit = async (ev: any, role: 'agent' | 'user' = 'agent') => {
    await session.sendSessionProtocolMessage({ id: randomUUID(), time: stamp += 200, role, turn: 'style-turn', ev });
};
await emit({ t: 'text', text: '继续验收 ACP 接入，确认搜索、终端和会话恢复的展示。' }, 'user');
await emit({ t: 'turn-start' });
await emit({ t: 'text', text: '这是一段用于开发环境版式验收的合成记录。\n\n正文、来源与执行记录保持同一阅读区域，详细信息仍可按需查看。' });
const sources = [
    ['Antigravity — Agent Client Protocol', 'https://antigravity.google/docs/cli/acp/'],
    ['Agent Client Protocol — Introduction', 'https://agentclientprotocol.com/get-started/introduction'],
    ['Antigravity CLI — Settings and reference', 'https://antigravity.google/docs/settings/'],
    ['Antigravity CLI — Troubleshooting', 'https://antigravity.google/docs/cli/troubleshooting/'],
    ['Agent Client Protocol — Session updates', 'https://agentclientprotocol.com/protocol/session-update'],
    ['Antigravity — Frequently asked questions', 'https://antigravity.google/docs/faq/'],
].map(([title, url]) => ({ title, url, snippet: '官方文档提供接口能力、配置与会话生命周期的说明。完整内容可打开来源查看。' }));
await emit({ t: 'tool-call-start', call: 'search', name: 'CodexWebSearch', title: '网络来源', description: '查询官方文档', args: { query: 'Antigravity ACP session lifecycle, configuration and eligibility documentation' } });
await emit({ t: 'tool-call-end', call: 'search', result: { results: sources } });
const command = 'docker compose --project-name dev-hapla --env-file .runtime/dev-hapla/dev.env -f scripts/acceptance/compose.coding.yml -f .runtime/dev-hapla/compose.override.yml exec -T coding-cli node --version';
await emit({ t: 'tool-call-start', call: 'command', name: 'CodexBash', title: '终端', description: '检查开发环境', args: { command, cwd: '/home/wws/hapla' } });
await emit({ t: 'tool-call-end', call: 'command', result: { command, cwd: '/home/wws/hapla', status: 'completed', exitCode: 0, durationMs: 80, stdout: 'v22.22.1\n' + Array.from({ length: 45 }, (_, i) => `验证记录 ${i + 1}: 开发环境检查结果`).join('\n') } });
await emit({ t: 'text', text: '记录中的命令和来源可以展开查看，普通排队消息与重启后待确认消息会分别显示。' });
await emit({ t: 'turn-end', status: 'completed' });
await session.flush();
const pw = await import(process.env.HAPLA_PLAYWRIGHT_MODULE ?? '/opt/hapla-browser/node_modules/playwright/index.mjs');
const browser = await pw[profile === 'iphone' ? 'webkit' : 'chromium'].launch({ headless: true, ...(profile === 'iphone' ? {} : { args: ['--no-sandbox'] }) });
const context = await browser.newContext({ ...(profile === 'desktop' ? { viewport: { width: 1440, height: 1050 } } : pw.devices[profile === 'iphone' ? 'iPhone 13' : 'Pixel 7']), colorScheme: 'dark', locale: 'zh-CN', recordVideo: { dir: join(output, 'video') } });
await context.addInitScript(({ token, secret }) => localStorage.setItem('auth_credentials', JSON.stringify({ token, secret })), { token, secret: secret.toString('base64url') });
const page = await context.newPage(); page.setDefaultTimeout(20_000);
const errors: string[] = []; page.on('pageerror', e => errors.push(e.message));
page.on('requestfailed', request => { const u=new URL(request.url()); log({ type:'request-failed', path:u.origin+u.pathname, reason:request.failure()?.errorText }); });
page.on('response', response => { if(response.status()>=400) { const u=new URL(response.url()); log({type:'http-error',path:u.origin+u.pathname,status:response.status()}); } });
const click = (locator: any) => profile === 'desktop' ? locator.click() : locator.tap();
async function settled(ready: () => boolean) {
    const deadline = Date.now() + 10000;
    while (!ready()) { assert(Date.now() < deadline, 'RPC result arrives'); await new Promise(resolve => setTimeout(resolve, 50)); }
}
const shot = (name: string) => page.screenshot({ path: join(output, name + '.png'), fullPage: true });
try {
    await page.goto((process.env.HAPLA_ACCEPTANCE_WEB_URL ?? 'http://web:8080') + '/session/' + session.sessionId);
    const search = page.locator('.hapla-search-sources'); await search.waitFor();
    assert.equal(await search.locator('a').count(), 3);
    assert((await page.locator('.hapla-codex-progress').first().boundingBox())!.height < 310);
    await shot('normal-dark');
    await click(page.getByRole('button', { name: '展开其余 3 条来源', exact: true })); assert.equal(await search.locator('a').count(), 6);
    await shot('sources-expanded');
    await click(page.getByRole('button', { name: '收起来源', exact: true })); assert.equal(await search.locator('a').count(), 3);
    await click(page.getByRole('button', { name: 'Coder 模式', exact: true }));
    const commandRow = page.locator('[data-hapla-tool="CodexBash"]'); await commandRow.waitFor();
    assert.equal(await commandRow.evaluate(el => getComputedStyle(el).backgroundColor), 'rgba(0, 0, 0, 0)');
    assert((await commandRow.boundingBox())!.height < 80);
    await shot('coder-dark');
    await click(page.getByRole('button', { name: '展开命令详情', exact: true }));
    await page.locator('.hapla-command-output').waitFor();
    assert((await commandRow.boundingBox())!.height < 390);
    await page.locator('.hapla-command-output').evaluate(el => { el.scrollTop = el.scrollHeight; });
    assert(await page.locator('.hapla-command-output').evaluate(el => el.scrollTop > 0));
    await page.locator('.hapla-command-output').evaluate(el => { el.scrollTop = 0; });
    await commandRow.scrollIntoViewIfNeeded();
    await shot('coder-expanded-dark');
    await page.emulateMedia({ colorScheme: 'light' }); await page.waitForTimeout(250); await shot('coder-expanded-light');
    await page.emulateMedia({ colorScheme: 'dark' });
    await click(page.getByRole('button', { name: '查看待发送队列', exact: true }));
    const recovery = page.getByLabel('重启后待确认消息', { exact: true });
    assert.equal(await recovery.getAttribute('open'), null);
    assert.equal(await page.getByText('上次重启前的账号验证问题', { exact: true }).isVisible(), false);
    await shot('queue-recovery-collapsed');
    await click(page.getByRole('button', { name: legacyQueue ? '发送下一条' : '继续队列', exact: true }));
    await settled(() => delivered.length === 1); assert.deepEqual(delivered, ['next']);
    await click(recovery.locator('summary'));
    await click(page.getByRole('button', { name: '确认重新发送', exact: true }).first());
    await settled(() => delivered.length === 2); assert.deepEqual(delivered, ['next', 'old-b']);
    await click(page.getByRole('button', { name: '删除', exact: true }).first());
    await settled(() => queue.size() === 0); assert.equal(queue.size(), 0);
    await page.locator('.hapla-followup-empty').waitFor();
    assert((await page.locator('.hapla-followup-empty').textContent())?.includes('没有待发送的消息'));
    await click(page.getByRole('button', { name: '收起队列', exact: true }));
    if (profile !== 'desktop') {
        await page.setViewportSize({ width: 844, height: 390 }); await shot('landscape');
    }
    assert.equal(errors.length, 0, errors.join('\n'));
    log({ type: 'passed', profile, legacyQueue, checks: ['flat reading flow', 'three source links and expand/collapse', 'command expansion and scroll', 'light and dark', 'unknown delivery isolated from queue resume', 'explicit retry and remove'] });
} catch (error) { await shot('failure').catch(() => {}); log({ type: 'failed', profile, message: String(error) }); throw error; }
finally { clearInterval(heartbeat); await context.close(); await browser.close(); await session.close(); machine.shutdown(); }
// All assertions and teardown completed; imported worker helpers may retain timers.
process.exit(0);
