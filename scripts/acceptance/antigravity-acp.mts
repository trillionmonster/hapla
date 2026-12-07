import assert from 'node:assert/strict';
import { existsSync, mkdirSync, writeFileSync, readFileSync, appendFileSync, openSync, renameSync } from 'node:fs';
import { randomBytes, randomUUID } from 'node:crypto';
import { spawn, execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { deflateSync } from 'node:zlib';
import { authGetToken } from '../../packages/hapla-cli/src/api/auth';
import { writeCredentialsLegacy, writeSettings } from '../../packages/hapla-cli/src/persistence';
import { decrypt } from '../../packages/hapla-cli/src/api/encryption';

assert(existsSync('/.dockerenv'), 'Run acceptance inside Docker');
assert.equal(process.env.HAPLA_ACCEPTANCE_STACK, 'dev-hapla');
assert.equal(new URL(process.env.HAPLA_SERVER_URL!).hostname, 'server');
assert(process.env.HAPLA_HOME_DIR?.includes('acp-acceptance'), 'Use a dedicated acceptance Hapla home');
const profile = process.env.PROFILE ?? 'desktop';
const real = process.env.HAPLA_ACP_ACCEPTANCE_NATIVE === '1';
const testImages = !real && process.env.HAPLA_ACP_ACCEPTANCE_IMAGES === '1';
const initialPrompt = real ? 'Reply with exactly HAPLA_NATIVE_WEB_OK. Do not use tools.' : 'ACP_INITIAL';
const output = process.env.HAPLA_ACCEPTANCE_OUTPUT ?? `/repo/artifacts/antigravity-acp/${real ? 'native-' : ''}${profile}`;
mkdirSync(output, { recursive: true });
const log = (value: object) => { const line = JSON.stringify({ at: new Date().toISOString(), ...value }); appendFileSync(join(output, 'actions.ndjson'), line + '\n'); console.log(line); };
const api = process.env.HAPLA_SERVER_URL!;
const origin = process.env.HAPLA_ACCEPTANCE_WEB_URL ?? 'http://web:8080';
const secret = randomBytes(32), token = await authGetToken(secret), machineId = randomUUID();
await writeCredentialsLegacy({ secret, token }); await writeSettings({ machineId, machineIdConfirmedByServer: true });
const root = `/workspace/acp-acceptance-${profile}-${randomUUID().slice(0, 8)}`;
mkdirSync(root, { recursive: true });
if (real) execFileSync('git', ['init', '-q'], { cwd: root });
const stateFile = join(root, 'native-state.json');
writeFileSync(stateFile, JSON.stringify({ sessions: {}, observations: [] }));
const native = () => JSON.parse(readFileSync(stateFile, 'utf8'));
const writeNative = (value: unknown) => { const temp = stateFile + '.driver'; writeFileSync(temp, JSON.stringify(value)); renameSync(temp, stateFile); };
const observations = () => native().observations;
const headers = { authorization: 'Bearer ' + token };
let sessionId = '';
const daemonLog = openSync(join(output, 'daemon.log'), 'a');
const daemon = spawn(process.execPath, ['/repo/packages/hapla-cli/dist/index.mjs', 'daemon', 'start-sync'], {
    cwd: root, env: { ...process.env, HAPLA_AGY_PATH: real ? '/home/node/.local/bin/agy' : '/repo/scripts/acceptance/fixtures/antigravity.cjs', HAPLA_CODEX_PATH: '/missing-acp-fixture-codex', HAPLA_ACP_FIXTURE_STATE: stateFile }, stdio: ['ignore', daemonLog, daemonLog],
});
const pw = await import(process.env.HAPLA_PLAYWRIGHT_MODULE ?? '/opt/hapla-browser/node_modules/playwright/index.mjs');
const browser = await pw[profile === 'iphone' ? 'webkit' : 'chromium'].launch({ headless: true, ...(profile === 'iphone' ? {} : { args: ['--no-sandbox'] }) });
const context = await browser.newContext({ ...(profile === 'desktop' ? { viewport: { width: 1440, height: 1000 } } : pw.devices[profile === 'iphone' ? 'iPhone 13' : 'Pixel 7']), colorScheme: 'dark', recordVideo: { dir: join(output, 'video') } });
await context.addInitScript(({ token, secret }) => { localStorage.setItem('auth_credentials', JSON.stringify({ token, secret })); }, { token, secret: secret.toString('base64url') });
if (testImages) await context.grantPermissions(['clipboard-read', 'clipboard-write']);
let page = await context.newPage(); page.setDefaultTimeout(25_000);
const errors: string[] = []; page.on('pageerror', error => { errors.push(error.message); log({ type: 'browser-error', message: error.message }); });
const click = (locator: any) => profile === 'desktop' ? locator.click() : locator.tap();
async function typeInput(locator: any, text: string) {
    await locator.fill('');
    if (profile === 'iphone') await locator.pressSequentially(text, { delay: 10 });
    else await locator.fill(text);
}
async function waitFor<T>(read: () => Promise<T> | T, ready: (value: T) => boolean, label: string): Promise<T> {
    const deadline = Date.now() + 45_000;
    do { const value = await read(); if (ready(value)) return value; await new Promise(resolve => setTimeout(resolve, 150)); } while (Date.now() < deadline);
    throw new Error('Timed out: ' + label);
}
async function runtime(id = sessionId) {
    const response = await fetch(api + '/v1/sessions', { headers }); assert(response.ok);
    const row = (await response.json()).sessions.find((row: any) => row.id === id);
    return { row, metadata: row?.metadata ? decrypt(secret, 'legacy', Buffer.from(row.metadata, 'base64')) as any : null, state: row?.agentState ? decrypt(secret, 'legacy', Buffer.from(row.agentState, 'base64')) as any : null };
}
const composer = () => page.locator('[id^="hapla-composer-"] textarea').first();
async function send(text: string) {
    await closeControls();
    await typeInput(composer(), text); await click(page.getByRole('button', { name: 'Send message', exact: true })); log({ type: 'send', text });
}
async function idle() { await waitFor(runtime, value => value.metadata?.acp?.busy === false, 'ACP idle'); }
async function promptSeen(text: string) { await waitFor(observations, values => values.some((value: any) => value.type === 'prompt' && value.text === text), 'native prompt ' + text); }
async function closeControls() {
    const close = page.getByRole('button', { name: '关闭会话设置', exact: true });
    if (await close.isVisible()) await click(close);
}
async function openControls() {
    if (await page.locator('section[data-agent="antigravity"]').isVisible()) return;
    const direct = page.getByRole('button', { name: 'Open session settings', exact: true });
    await direct.or(page.getByRole('button', { name: '更多输入操作', exact: true })).first().waitFor();
    if (await direct.isVisible()) await click(direct);
    else {
        await click(page.getByRole('button', { name: '更多输入操作', exact: true }));
        await click(page.getByRole('menuitem', { name: 'Open session settings', exact: true }));
    }
    await page.locator('section[data-agent="antigravity"]').waitFor();
}
async function chooseDelivery(mode: 'queue' | 'steer' | 'replace' | 'btw') {
    await closeControls();
    await click(page.getByRole('button', { name: '选择发送方式', exact: true }));
    assert.equal(await page.getByRole('menuitemradio').count(), 4, 'Native fork and adapter delivery support expose all four shared modes');
    await page.getByRole('menu', { name: '发送方式', exact: true }).evaluate(async (menu: HTMLElement) => {
        await Promise.all(menu.getAnimations().map(animation => animation.finished));
        const box = menu.getBoundingClientRect();
        if (box.x < 0 || box.right > innerWidth || box.y < 0 || box.bottom > innerHeight || !menu.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2))) throw new Error('Delivery menu is clipped or covered');
    });
    await page.screenshot({ path: join(output, 'delivery-menu.png'), fullPage: true, animations: 'disabled', scale: 'css' });
    await click(page.getByRole('menuitemradio', { name: ({ queue: '排队下一轮', steer: '补充当前任务', replace: '停止并发送', btw: '旁问 BTW' })[mode], exact: true }));
}

try {
    await waitFor(async () => (await fetch(api + '/v1/machines', { headers })).json(), data => (Array.isArray(data) ? data : data.machines ?? []).some((row: any) => row.id === machineId && row.active), 'fixture worker online');
    await page.goto(origin + '/new');
    await click(page.getByRole('button', { name: '选择工作目录', exact: true }));
    await page.getByRole('textbox', { name: '目录路径', exact: true }).fill(root);
    await click(page.getByRole('button', { name: '使用此路径', exact: true }));
    await page.getByRole('textbox', { name: '目录路径', exact: true }).waitFor({ state: 'hidden' });
    await page.locator('.hapla-agent-settings.is-embedded[data-agent="antigravity"]').waitFor();
    await page.getByRole('combobox', { name: '思考深度', exact: true }).waitFor();
    await page.getByRole('combobox', { name: '执行权限', exact: true }).selectOption('yolo');
    if (!real) {
        await page.getByRole('combobox', { name: '模型', exact: true }).selectOption('model-b');
        await page.getByRole('combobox', { name: '思考深度', exact: true }).selectOption('high');
        await page.getByRole('combobox', { name: '工作模式', exact: true }).selectOption('plan');
    } else {
        const thinking = page.getByRole('combobox', { name: '思考深度', exact: true });
        if (await thinking.locator('option[value="low"]').count()) await thinking.selectOption('low');
    }
    await page.screenshot({ path: join(output, 'before-first-prompt.png'), fullPage: true });
    assert.equal((await (await fetch(api + '/v1/sessions', { headers })).json()).sessions.length, 0, 'Configuration discovery creates no Hapla conversation');
    const initialComposer = page.getByRole('textbox', { name: 'Session prompt', exact: true });
    if (testImages) {
        assert(await page.evaluate(() => window.isSecureContext), 'Image paste acceptance needs a secure context such as container localhost');
        const chunk = (type: string, data: Buffer) => {
            const value = Buffer.concat([Buffer.from(type), data]); let crc = 0xffffffff;
            for (const byte of value) { crc ^= byte; for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0); }
            const size = Buffer.alloc(4); size.writeUInt32BE(data.length); const checksum = Buffer.alloc(4); checksum.writeUInt32BE((crc ^ 0xffffffff) >>> 0);
            return Buffer.concat([size, value, checksum]);
        };
        const header = Buffer.alloc(13); header.writeUInt32BE(1); header.writeUInt32BE(1, 4); header[8] = 8; header[9] = 6;
        const png = Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]), chunk('IHDR', header), chunk('IDAT', deflateSync(Buffer.from([0,255,0,0,255]))), chunk('IEND', Buffer.alloc(0))]);
        const chooser = page.waitForEvent('filechooser'); await click(page.getByRole('button', { name: 'Attach image', exact: true }));
        await (await chooser).setFiles({ name: 'acp.png', mimeType: 'image/png', buffer: png });
        await page.getByRole('button', { name: 'Remove image 1', exact: true }).waitFor();
        await page.evaluate(async (bytes: number[]) => { await navigator.clipboard.write([new ClipboardItem({ 'image/png': new Blob([new Uint8Array(bytes)], { type: 'image/png' }) })]); }, [...png]);
        await initialComposer.focus(); await page.keyboard.press('Control+V');
        await page.getByRole('button', { name: 'Remove image 2', exact: true }).waitFor(); log({ type: 'selected-and-pasted-images' });
    }
    await typeInput(initialComposer, initialPrompt);
    assert.equal(await initialComposer.inputValue(), initialPrompt);
    log({ type: 'initial-draft', value: await initialComposer.inputValue() });
    if (!real) {
        writeNative({ ...native(), failConfig: true });
        await click(page.getByRole('button', { name: 'Start session', exact: true }));
        await click(page.getByRole('button', { name: /^(OK|确定)$/, exact: true }));
        assert.equal(await initialComposer.inputValue(), initialPrompt);
        assert(!observations().some((row: any) => row.type === 'prompt'), 'Rejected setup must not send the first prompt');
        assert.equal((await (await fetch(api + '/v1/sessions', { headers })).json()).sessions.length, 1, 'Only one pending conversation');
        log({ type: 'initial-configuration-failure-preserves-draft' });
    }
    await click(page.getByRole('button', { name: 'Start session', exact: true }));
    await page.waitForURL(/\/session\//); sessionId = new URL(page.url()).pathname.split('/').pop()!;
    if (real) await page.getByText('HAPLA_NATIVE_WEB_OK', { exact: true }).last().waitFor({ timeout: 90_000 });
    else { await promptSeen('ACP_INITIAL'); const first = observations().find((row: any) => row.type === 'prompt'); assert(first.config.some((row: any) => row[0] === 'model' && row[1] === 'model-b')); assert(first.config.some((row: any) => row[0] === 'thinking' && row[1] === 'high')); log({ type: 'first-prompt-native-configuration-verified' }); if (testImages) assert(observations().some((row: any) => row.type === 'prompt' && row.hasImage && row.imageCount === 2)); }
    await idle(); log({ type: 'created', sessionId, real });
    await page.getByRole('button', { name: '选择发送方式', exact: true }).waitFor();
    assert.equal(await page.getByRole('button', { name: '选择发送方式', exact: true }).count(), 1);
    assert.equal(await page.getByRole('button', { name: '打开旁问侧栏', exact: true }).count(), 1);
    await openControls();
    assert.equal(await page.getByRole('combobox', { name: '运行中发送', exact: true }).count(), 0, 'Delivery belongs to the shared composer, not agent settings');
    await closeControls();
    assert.equal((await runtime()).metadata.flavor, 'antigravity');
    assert.equal((await runtime()).metadata.acp.permissionMode, 'yolo');
    if (real) {
        await send('Use the terminal tool to run exactly: printf HAPLA_NATIVE_YOLO_OK > yolo-native.txt && git status --untracked-files=all --short . Then reply HAPLA_NATIVE_YOLO_OK. Do not ask for manual approval.');
        await waitFor(async () => {
            const current = await runtime();
            assert(!Object.values(current.state?.requests ?? {}).some((request: any) => request.tool === 'AcpPermission'), 'YOLO terminal tool must not ask for approval');
            return existsSync(join(root, 'yolo-native.txt')) && readFileSync(join(root, 'yolo-native.txt'), 'utf8') === 'HAPLA_NATIVE_YOLO_OK';
        }, Boolean, 'real YOLO terminal file write');
        await idle(); log({ type: 'native-yolo-terminal-verified' });
        await openControls();
        const current = await runtime();
        const thinking = current.metadata.acp.configOptions.find((row: any) => row.category === 'thought_level');
        const low = thinking?.options?.find((row: any) => row.value === 'low');
        if (low) {
            await page.getByRole('combobox', { name: '思考深度', exact: true }).selectOption(low.value);
            await waitFor(runtime, value => value.metadata.acp.configOptions.find((row: any) => row.id === thinking.id)?.currentValue === low.value, 'native thinking option');
        }
        await send('Use the Hapla MCP tool change_title to set this conversation title to ACP native verified. Then reply exactly HAPLA_NATIVE_MCP_OK. Do not use other tools.');
        await waitFor(async () => {
            if (await page.getByText('HAPLA_NATIVE_MCP_OK', { exact: true }).last().isVisible().catch(() => false)) return true;
            const current = await runtime();
            assert(!Object.values(current.state?.requests ?? {}).some((request: any) => request.tool === 'AcpPermission'), 'YOLO must not require a manual native approval');
            return false;
        }, Boolean, 'real MCP tool and model reply');
        await idle(); const titleMetadata = (await runtime()).metadata; assert.equal(titleMetadata.summary?.text ?? titleMetadata.name, 'ACP native verified');
        log({ type: 'native-mcp-verified' });
        const before = await runtime(); const nativeId = before.metadata.acp.sessionId;
        process.kill(before.metadata.hostPid, 'SIGTERM');
        await waitFor(runtime, value => value.metadata?.acp?.closed === true, 'native runtime closed');
        await send('Use the terminal tool to run exactly: printf HAPLA_NATIVE_RESUME_OK > yolo-native-after-resume.txt . Then reply exactly HAPLA_NATIVE_RESUME_OK.');
        await page.getByText('HAPLA_NATIVE_RESUME_OK', { exact: true }).last().waitFor({ timeout: 90_000 });
        const records = (await (await fetch(api + '/v1/sessions', { headers })).json()).sessions;
        const replacement = records.find((row: any) => row.id !== sessionId && row.conversationId === before.row.conversationId); assert(replacement);
        sessionId = replacement.id; await idle();
        const metadata = (await runtime()).metadata;
        assert.equal(metadata.acp.sessionId, nativeId);
        assert.equal(metadata.acp.permissionMode, 'yolo');
        assert.equal(readFileSync(join(root, 'yolo-native-after-resume.txt'), 'utf8'), 'HAPLA_NATIVE_RESUME_OK');
        if (low) assert.equal(metadata.acp.configOptions.find((row: any) => row.id === thinking.id)?.currentValue, low.value);
        assert.equal(errors.length, 0, errors.join('\n'));
        await page.screenshot({ path: join(output, 'final.png'), fullPage: true }); log({ type: 'passed', profile, real, nativeSessionId: nativeId });
    } else {
    await openControls();
    if (await page.getByRole('combobox', { name: '模型', exact: true }).inputValue() !== 'model-b') await page.getByRole('combobox', { name: '模型', exact: true }).selectOption('model-b');
    await waitFor(runtime, value => value.metadata?.acp?.configOptions.find((option: any) => option.id === 'model')?.currentValue === 'model-b', 'native Model B');
    writeNative({ ...native(), failConfig: true });
    await page.getByRole('combobox', { name: '模型', exact: true }).selectOption('model-a');
    await page.getByRole('alert').filter({ hasText: 'rejected configuration' }).waitFor();
    assert.equal((await runtime()).metadata.acp.configOptions[0].currentValue, 'model-b');
    await page.getByRole('combobox', { name: '模型', exact: true }).selectOption('model-a');
    await waitFor(runtime, value => value.metadata?.acp?.configOptions[0]?.currentValue === 'model-a', 'configuration retry');
    await page.getByRole('combobox', { name: '思考深度', exact: true }).selectOption('high');
    await waitFor(runtime, value => value.metadata?.acp?.configOptions.find((option: any) => option.id === 'thinking')?.currentValue === 'high', 'native High');
    await page.reload(); await openControls();
    await waitFor(async () => page.getByRole('combobox', { name: '思考深度', exact: true }).inputValue(), value => value === 'high', 'configuration survives reload');
    await click(page.locator('.hapla-agent-commands summary'));
    await click(page.getByRole('button', { name: '/plan: Plan a task', exact: true }));
    assert.equal((await composer().inputValue()).trim(), '/plan'); await composer().fill('');
    await send('ACP_PERMISSION_YOLO');
    await waitFor(() => existsSync(join(root, 'acp-result.txt')), Boolean, 'YOLO native file edit without manual approval'); await idle();
    assert(!Object.values((await runtime()).state?.requests ?? {}).some((request: any) => request.tool === 'AcpPermission'));
    await openControls();
    await page.getByRole('combobox', { name: '执行权限', exact: true }).selectOption('default');
    await waitFor(runtime, value => value.metadata.acp.permissionMode === 'default', 'Default approval restored');
    await send('ACP_PERMISSION');
    await waitFor(runtime, value => Object.values(value.state?.requests ?? {}).some((request: any) => request.tool === 'AcpPermission'), 'permission request');
    assert.equal(await page.locator('[data-hapla-tool="AcpPermission"] pre').count(), 0, 'Native approval does not dump protocol JSON into the conversation');
    await click(page.getByRole('button', { name: 'Allow this edit', exact: true }).first());
    await waitFor(() => existsSync(join(root, 'acp-result.txt')), Boolean, 'approved file edit'); await idle();
    assert.equal(readFileSync(join(root, 'acp-result.txt'), 'utf8'), 'approved ACP edit\n'); log({ type: 'permission-file-verified' });
    await send('ACP_PERMISSION_SWITCH');
    await waitFor(runtime, value => Object.values(value.state?.requests ?? {}).some((request: any) => request.tool === 'AcpPermission'), 'approval pending before enabling YOLO');
    await openControls();
    await page.getByRole('combobox', { name: '执行权限', exact: true }).selectOption('yolo');
    await idle();
    assert(!Object.values((await runtime()).state?.requests ?? {}).some((request: any) => request.tool === 'AcpPermission'));
    log({ type: 'yolo-approval-and-live-switch-verified' });
    await send('ACP_FORM');
    await page.getByRole('textbox', { name: 'Count', exact: true }).first().waitFor();
    await click(page.getByRole('radio', { name: 'careful', exact: true }).first());
    await page.getByRole('textbox', { name: 'Count', exact: true }).first().fill('-1.5');
    await click(page.getByRole('button', { name: '提交回答', exact: true }).first());
    await page.getByRole('alert').filter({ hasText: '提交失败' }).first().waitFor();
    assert.equal(await page.getByRole('textbox', { name: 'Count', exact: true }).first().inputValue(), '-1.5');
    await page.getByRole('textbox', { name: 'Count', exact: true }).first().fill('3');
    await click(page.getByRole('button', { name: '提交回答', exact: true }).first());
    await waitFor(observations, rows => rows.some((row: any) => row.type === 'form' && row.result?.content?.count === 3), 'form retry accepted'); await idle();
    await chooseDelivery('steer');
    await waitFor(runtime, value => value.metadata?.acp?.followupMode === 'steer', 'steering selected');
    await send('ACP_HOLD'); await promptSeen('ACP_HOLD');
    await send('ACP_STEER'); await promptSeen('ACP_STEER'); await idle(); log({ type: 'native-steering-verified' });
    await chooseDelivery('queue');
    await waitFor(runtime, value => value.metadata?.acp?.followupMode === 'queue', 'queue selected');
    await send('ACP_HOLD_QUEUE'); await promptSeen('ACP_HOLD_QUEUE');
    await send('ACP_QUEUED');
    await waitFor(runtime, value => value.metadata?.acp?.queuedCount === 1, 'follow-up queued');
    await click(page.getByRole('button', { name: '查看待发送队列', exact: true }));
    await page.getByRole('region', { name: '待发送队列', exact: true }).waitFor();
    await page.screenshot({ path: join(output, 'queue.png'), fullPage: true });
    await click(page.getByRole('button', { name: '修改', exact: true }).first());
    await page.getByRole('textbox', { name: '编辑排队消息', exact: true }).fill('ACP_QUEUED_EDIT');
    await click(page.getByRole('button', { name: '保存', exact: true }));
    await waitFor(runtime, value => value.state?.acpInputs?.items[0]?.message === 'ACP_QUEUED_EDIT', 'ACP queue edit persists');
    await click(page.getByRole('button', { name: '暂停队列', exact: true }));
    await waitFor(runtime, value => value.state?.acpInputs?.paused === true, 'ACP queue paused');
    await click(page.getByRole('button', { name: '收起队列', exact: true }));
    assert(!observations().some((row: any) => row.type === 'prompt' && row.text === 'ACP_QUEUED'));
    // Stop through the browser; queued work runs after the cancelled native turn.
    const stopButton = page.getByRole('button', { name: /Stop|停止|中断/ }).first();
    await click(stopButton); await idle();
    assert(!observations().some((row: any) => row.type === 'prompt' && row.text === 'ACP_QUEUED_EDIT'));
    await click(page.getByRole('button', { name: '查看待发送队列', exact: true }));
    await click(page.getByRole('button', { name: '继续队列', exact: true }));
    await promptSeen('ACP_QUEUED_EDIT'); await idle();
    await click(page.getByRole('button', { name: '收起队列', exact: true })); log({ type: 'cancel-and-queue-verified' });
    const memory = 'main-' + randomUUID().slice(0, 8);
    const sideMemory = 'side-' + randomUUID().slice(0, 8);
    await send('ACP_REMEMBER ' + memory); await idle();
    await send('ACP_HOLD_MAIN'); await promptSeen('ACP_HOLD_MAIN');
    await chooseDelivery('btw');
    writeNative({ ...native(), failFork: true, cancelDelayMs: 150 });
    await send('ACP_READ_MEMORY');
    await click(page.getByRole('button', { name: /^(OK|确定)$/, exact: true }));
    assert.equal(await composer().inputValue(), 'ACP_READ_MEMORY', 'Fork failure keeps the draft');
    await send('ACP_READ_MEMORY');
    const sideState = await waitFor(runtime, value => value.state?.acpSideChats?.[0]?.status === 'idle', 'native fork answers independently');
    const side = sideState.state.acpSideChats[0];
    assert.notEqual(side.threadId, sideState.metadata.acp.sessionId);
    assert(side.messages.at(-1).text.includes(memory));
    assert.equal(sideState.metadata.acp.busy, true, 'Main work continues during side answer');
    assert.equal(sideState.state.acpSideChats.length, 1, 'Retry uses the same prepared side');
    await page.screenshot({ path: join(output, 'side-parallel.png'), fullPage: true, scale: 'css' });
    if (profile !== 'desktop') { await openControls(); assert.equal(await page.getByRole('combobox', { name: '执行权限', exact: true }).inputValue(), 'yolo'); await closeControls(); }
    await send('ACP_HOLD_SIDE');
    await waitFor(runtime, value => value.state.acpSideChats[0]?.status === 'running', 'side task running');
    const viewport = page.viewportSize()!;
    await page.setViewportSize({ width: profile === 'desktop' ? 1000 : viewport.width, height: 360 });
    await click(page.getByRole('button', { name: '停止旁问', exact: true }).first());
    await waitFor(runtime, value => value.state.acpSideChats[0]?.status === 'interrupted', 'stop affects only side');
    assert.equal((await runtime()).metadata.acp.busy, true);
    await page.screenshot({ path: join(output, 'side-low-height.png'), scale: 'css' });
    await page.setViewportSize(viewport);
    await chooseDelivery('replace');
    await send('ACP_REPLACED'); await promptSeen('ACP_REPLACED'); await idle();
    const nativeMain = (await runtime()).metadata.acp.sessionId;
    const order = observations();
    const replaced = order.findIndex((row: any) => row.type === 'prompt' && row.text === 'ACP_REPLACED');
    assert(order.slice(0, replaced).some((row: any) => row.type === 'cancel-complete' && row.sessionId === nativeMain));
    await chooseDelivery('btw'); await send('ACP_REMEMBER ' + sideMemory);
    await waitFor(runtime, value => value.state.acpSideChats[0]?.status === 'idle', 'continue native side conversation');
    await click(page.getByRole('button', { name: '收起旁问', exact: true }));
    await send('ACP_READ_MEMORY'); await idle();
    await page.getByText('ACP fixture: ' + memory, { exact: true }).last().waitFor();
    log({ type: 'replace-barrier-side-isolation-and-low-height-stop-verified', sideNativeId: side.threadId });
    const before = await runtime(); const nativeId = before.metadata.acp.sessionId;
    log({ type: 'fixture-permission-before-resume', mode: before.metadata.acp.permissionMode });
    log({ type: 'permission-before-fixture-resume', mode: before.metadata.acp.permissionMode });
    // Simulate a worker child disappearing, then send through the same visible conversation.
    process.kill(before.metadata.hostPid, 'SIGTERM');
    await waitFor(runtime, value => value.metadata?.lifecycleState === 'sleeping', 'worker sleep');
    await send('ACP_RESUMED'); await promptSeen('ACP_RESUMED');
    await waitFor(async () => (await (await fetch(api + '/v1/sessions', { headers })).json()).sessions, rows => rows.some((row: any) => row.id !== sessionId && row.conversationId === before.row.conversationId), 'new runtime on same conversation');
    assert(observations().some((row: any) => row.method === 'session/resume' && row.sessionId === nativeId));
    const records = (await (await fetch(api + '/v1/sessions', { headers })).json()).sessions;
    const resumed = records.find((row: any) => row.id !== sessionId && row.conversationId === before.row.conversationId);
    log({ type: 'permission-after-fixture-resume', mode: decrypt(secret, 'legacy', Buffer.from(resumed.metadata, 'base64')).acp.permissionMode });
    assert.equal(decrypt(secret, 'legacy', Buffer.from(resumed.metadata, 'base64')).acp.permissionMode, 'yolo');
    // Open the historical link in a fresh tab. Keep the running tab's history
    // requests alive instead of aborting them during a full document navigation.
    page = await context.newPage(); page.setDefaultTimeout(25_000);
    page.on('pageerror', error => { errors.push(error.message); log({ type: 'browser-error', message: error.message }); });
    await page.goto(origin + '/session/' + sessionId); await openControls();
    assert.equal(await page.getByRole('combobox', { name: '执行权限', exact: true }).inputValue(), 'yolo');
    const resumedPermission = async () => {
        const rows = (await (await fetch(api + '/v1/sessions', { headers })).json()).sessions;
        return decrypt(secret, 'legacy', Buffer.from(rows.find((row: any) => row.id === resumed.id).metadata, 'base64')).acp.permissionMode;
    };
    await page.getByRole('combobox', { name: '执行权限', exact: true }).selectOption('default');
    await waitFor(resumedPermission, value => value === 'default', 'original link controls resumed worker approvals');
    await page.getByRole('combobox', { name: '执行权限', exact: true }).selectOption('yolo');
    await waitFor(resumedPermission, value => value === 'yolo', 'original link restores YOLO on resumed worker');
    await closeControls();
    await click(page.getByRole('button', { name: '打开旁问侧栏', exact: true }));
    await send('ACP_READ_MEMORY');
    const sideRestored = await waitFor(() => runtime(resumed.id), value => value.state?.acpSideChats?.[0]?.status === 'idle' && value.state.acpSideChats[0].messages.at(-1)?.text.includes(sideMemory), 'same native side restored from historical main URL');
    assert.equal(sideRestored.state.acpSideChats[0].threadId, side.threadId);
    assert.equal(observations().filter((row: any) => row.method === 'session/fork').length, 2, 'one failed attempt and one native fork; restoration creates none');
    await click(page.getByRole('button', { name: '收起旁问', exact: true }));
    await openControls();
    // Save a different model on the replacement, then sleep through the same
    // menu users see. An old URL must restore this snapshot, not its first one.
    await page.getByRole('combobox', { name: '模型', exact: true }).selectOption('model-b');
    const rows = async () => (await (await fetch(api + '/v1/sessions', { headers })).json()).sessions;
    const metadataFor = async (id: string) => decrypt(secret, 'legacy', Buffer.from((await rows()).find((row: any) => row.id === id).metadata, 'base64')) as any;
    await waitFor(() => metadataFor(resumed.id), value => value.acp.configOptions.find((option: any) => option.id === 'model')?.currentValue === 'model-b', 'replacement model saved');
    await closeControls();
    await click(page.getByRole('button', { name: 'Back', exact: true }));
    await page.waitForURL(url => url.pathname === '/');
    await click(page.getByRole('button', { name: /^Actions for / }).first());
    await page.screenshot({ path: join(output, 'sleep-menu.png'), fullPage: true });
    await click(page.getByRole('button', { name: /休眠/ }));
    await waitFor(() => metadataFor(resumed.id), value => value.acp.closed && value.lifecycleState === 'sleeping', 'menu sleep closes current native runtime');
    await waitFor(() => { try { process.kill((before.metadata.hostPid), 0); return false; } catch { return true; } }, Boolean, 'original runtime exited');
    const sleepingMetadata = await metadataFor(resumed.id);
    await waitFor(() => { try { process.kill(sleepingMetadata.hostPid, 0); return false; } catch { return true; } }, Boolean, 'sleep releases replacement process');
    log({ type: 'menu-sleep-verified', runtime: resumed.id });
    page = await context.newPage(); page.setDefaultTimeout(25_000);
    page.on('pageerror', error => { errors.push(error.message); log({ type: 'browser-error', message: error.message }); });
    await page.goto(origin + '/session/' + sessionId);
    await send('ACP_AFTER_SLEEP'); await promptSeen('ACP_AFTER_SLEEP');
    const awakened = await waitFor(rows, values => values.some((row: any) => row.id !== sessionId && row.id !== resumed.id && row.conversationId === before.row.conversationId), 'send wakes same conversation from original URL');
    const newest = awakened.find((row: any) => row.id !== sessionId && row.id !== resumed.id && row.conversationId === before.row.conversationId);
    const restored = await waitFor(() => metadataFor(newest.id), value => value.acp.busy === false, 'awakened native runtime idle');
    assert.equal(restored.acp.sessionId, nativeId);
    assert.equal(restored.acp.permissionMode, 'yolo');
    assert.equal(restored.acp.configOptions.find((option: any) => option.id === 'model').currentValue, 'model-b');
    assert.equal(restored.acp.configOptions.find((option: any) => option.id === 'thinking').currentValue, 'high');
    assert.equal(observations().filter((row: any) => row.method === 'session/resume' && row.sessionId === nativeId).length, 2);
    assert.equal(observations().filter((row: any) => row.type === 'prompt' && row.text === 'ACP_AFTER_SLEEP').length, 1);
    log({ type: 'menu-sleep-auto-resume-verified', nativeSessionId: nativeId, savedModel: 'model-b', permission: 'yolo' });
    assert.equal(errors.length, 0, errors.join('\n'));
    await page.screenshot({ path: join(output, 'final.png'), fullPage: true });
    log({ type: 'passed', profile, nativeSessionId: nativeId });
    }
} catch (error) {
    await page.screenshot({ path: join(output, 'failure.png'), fullPage: true }).catch(() => {});
    log({ type: 'failed', message: error instanceof Error ? error.message : String(error) }); throw error;
} finally {
    const records = await fetch(api + '/v1/sessions', { headers }).then(response => response.json()).catch(() => ({ sessions: [] }));
    for (const row of records.sessions ?? []) {
        const metadata = decrypt(secret, 'legacy', Buffer.from(row.metadata, 'base64')) as any;
        if (metadata?.hostPid && metadata.machineId === machineId) { try { process.kill(metadata.hostPid, 'SIGTERM'); } catch {} }
    }
    daemon.kill('SIGTERM'); await context.close(); await browser.close();
}
