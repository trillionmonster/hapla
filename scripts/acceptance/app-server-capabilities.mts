import assert from 'node:assert/strict';
import { existsSync, mkdirSync, appendFileSync, writeFileSync, readFileSync, openSync, rmSync } from 'node:fs';
import { randomBytes, randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { join } from 'node:path';
import { authGetToken } from '../../packages/hapla-cli/src/api/auth';
import { writeCredentialsLegacy, writeSettings } from '../../packages/hapla-cli/src/persistence';
import { encrypt, decrypt } from '../../packages/hapla-cli/src/api/encryption';
import { git } from '../../packages/hapla-cli/src/modules/git/gitProcess';
import { mapCodexMcpMessageToSessionEnvelopes } from '../../packages/hapla-cli/src/codex/utils/sessionProtocolMapper';
import { startResponsesFixture } from './fixtures/responses.mts';

assert(existsSync('/.dockerenv'), 'Acceptance must run inside Docker');
assert.equal(process.env.HAPLA_ACCEPTANCE_STACK, 'dev-hapla');
assert(process.env.HAPLA_HOME_DIR?.startsWith('/tmp/') && process.env.CODEX_HOME?.startsWith('/tmp/'), 'Use dedicated temporary Hapla and Codex homes');
assert.equal(new URL(process.env.HAPLA_SERVER_URL!).hostname, 'server');
const api = process.env.HAPLA_SERVER_URL!; const origin = process.env.HAPLA_ACCEPTANCE_WEB_URL ?? 'http://web:8080';
const output = process.env.HAPLA_ACCEPTANCE_OUTPUT ?? '/repo/artifacts/appserver-capabilities/browser'; mkdirSync(output, { recursive: true });
const log = (value: object) => { const line = JSON.stringify({ at: new Date().toISOString(), ...value }); appendFileSync(join(output, 'actions.ndjson'), line + '\n'); console.log(line); };
const profile = process.env.PROFILE ?? 'desktop';
const observations: any[] = [];
const provider = await startResponsesFixture(value => { observations.push(value); log(value); });
mkdirSync(process.env.CODEX_HOME!, { recursive: true });
writeFileSync(join(process.env.CODEX_HOME!, 'config.toml'), `model = "gpt-6-astra"\nmodel_provider = "hapla_fixture"\nmodel_reasoning_effort = "low"\nmodel_context_window = 262144\n[model_providers.hapla_fixture]\nname = "Hapla deterministic fixture"\nbase_url = "${provider.url}"\nwire_api = "responses"\nrequires_openai_auth = false\n`);
await waitFor(async () => fetch(api + '/health').then(response => response.ok).catch(() => false), value => value, 'development server health');
const secret = randomBytes(32); const token = await authGetToken(secret);
await writeCredentialsLegacy({ secret, token }); await writeSettings({ machineId: randomUUID(), machineIdConfirmedByServer: true });
const root = `/workspace/coding-acceptance-${randomUUID().slice(0, 8)}`; mkdirSync(root, { recursive: true });
await git(root, ['init', '-b', 'main']); await git(root, ['config', 'user.name', 'Hapla acceptance']); await git(root, ['config', 'user.email', 'acceptance@hapla.test']);
writeFileSync(join(root, 'tracked.txt'), 'original\n'); await git(root, ['add', '.']); await git(root, ['commit', '-m', 'fixture base']);
const daemonOutput = openSync(join(output, 'daemon.log'), 'a');
const daemon = spawn(process.execPath, ['/repo/packages/hapla-cli/dist/index.mjs', 'daemon', 'start-sync'], { cwd: root, env: process.env, stdio: ['ignore', daemonOutput, daemonOutput] });
process.once('exit', () => { daemon.kill('SIGTERM'); });
const pw = await import(process.env.HAPLA_PLAYWRIGHT_MODULE || '/opt/hapla-browser/node_modules/playwright/index.mjs');
const browser = await pw[profile === 'iphone' ? 'webkit' : 'chromium'].launch({ headless: true, ...(profile === 'iphone' ? {} : { args: ['--no-sandbox'], ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}) }) });
const context = await browser.newContext({ ...(profile === 'desktop' ? { viewport: { width: 1440, height: 1000 } } : pw.devices[profile === 'iphone' ? 'iPhone 13' : 'Pixel 7']), locale: 'en-US', recordVideo: { dir: join(output, 'video') } });
await context.addInitScript(({ token, secret }) => { localStorage.setItem('auth_credentials', JSON.stringify({ token, secret })); }, { token, secret: secret.toString('base64url') });
const page = await context.newPage();
page.on('requestfailed', request => { const url = new URL(request.url()); log({ type: 'request-failed', method: request.method(), url: url.origin + url.pathname, error: request.failure()?.errorText }); });
const pendingRequests = new Set<any>(); let networkChangedAt = Date.now();
page.on('request', request => { if (new URL(request.url()).origin === origin && /\/v[0-9]+\//.test(new URL(request.url()).pathname)) { pendingRequests.add(request); networkChangedAt = Date.now(); } });
const finishedRequest = (request: any) => { if (pendingRequests.delete(request)) networkChangedAt = Date.now(); };
page.on('requestfinished', finishedRequest); page.on('requestfailed', finishedRequest);
page.setDefaultTimeout(30_000); const errors: string[] = []; page.on('pageerror', e => { errors.push(e.message); log({type:'browser-error',name:e.name,message:e.message,stack:e.stack}); });
const headers = { authorization: 'Bearer ' + token };
async function sessions() { const response = await fetch(api + '/v1/sessions', { headers }); assert(response.ok); return (await response.json()).sessions; }
async function waitFor<T>(read: () => Promise<T>, ready: (value: T) => boolean, label: string): Promise<T> {
    const deadline = Date.now() + 60_000; let value: T;
    do { value = await read(); if (ready(value)) return value; await new Promise(resolve => setTimeout(resolve, 200)); } while (Date.now() < deadline);
    throw new Error(`Timed out: ${label}`);
}

async function runtime() {
    const record = (await sessions()).find((s:any)=>s.id===sessionId);
    return { record, metadata: record?.metadata ? decrypt(secret,'legacy',Buffer.from(record.metadata,'base64')) as any : null,
      state: record?.agentState ? decrypt(secret,'legacy',Buffer.from(record.agentState,'base64')) as any : null };
}
let sessionId = '';
await page.addInitScript(() => { (window as any).__stateTouches=0; addEventListener('pointerdown',(event:PointerEvent)=>{if(event.pointerType==='touch')(window as any).__stateTouches++;}); });
const click = (locator:any) => profile==='desktop' ? locator.click() : locator.tap();
async function openSettings(p:any) {
    const direct=p.getByRole('button',{name:'Open session settings',exact:true});
    if(p!==page || profile==='desktop') { await direct.click(); return; }
    if(await direct.isVisible().catch(()=>false)) { await direct.tap(); return; }
    await p.getByRole('button',{name:'更多输入操作',exact:true}).tap();
    await p.getByRole('menuitem',{name:'Open session settings',exact:true}).tap();
}
async function openSessionTools() {
    const direct=page.getByRole('button',{name:'更多会话操作',exact:true});
    if(await direct.isVisible().catch(()=>false)) return click(direct);
    await click(page.getByRole('button',{name:'更多输入操作',exact:true}));
    await click(page.getByRole('menuitem',{name:'更多会话操作',exact:true}));
}
async function dismiss(p:any) { if(p===page && profile!=='desktop') await p.touchscreen.tap(4,p.viewportSize().height-4);else await p.keyboard.press('Escape'); }
const composer=(p:any)=>p.locator('[id^="hapla-composer-"] textarea').first();
async function send(p:any, marker:string) {
    const before=(await runtime()).state?.codexInputs?.receipts?.at(-1)?.id;
    await composer(p).fill(marker); await (p===page ? click(p.getByRole('button',{name:'Send message',exact:true})) : p.getByRole('button',{name:'Send message',exact:true}).click());
    await waitFor(runtime,s=>s.state?.codexInputs?.receipts?.at(-1)?.id!==before && s.state?.codexInputs?.receipts?.at(-1)?.status==='completed','native completion '+marker);
}
try {
    await waitFor(async ()=>(await fetch(api+'/v1/machines',{headers})).json(),data=>(Array.isArray(data)?data:data.machines??[]).some((m:any)=>m.active),'fixture machine online');
    await page.goto(origin+'/new');
    await click(page.getByRole('button',{name:'选择工作目录',exact:true}));
    await page.getByRole('textbox',{name:'目录路径',exact:true}).fill(root);
    await click(page.getByRole('button',{name:'使用此路径',exact:true}));
    await page.getByRole('button',{name:'使用此路径',exact:true}).waitFor({ state: 'hidden' });
    await page.getByRole('textbox',{name:'Session prompt',exact:true}).fill('为项目整理实施计划，分工审查并给出建议。');
    await page.getByRole('textbox',{name:'Session prompt',exact:true}).blur();
    // Touch submission must observe the committed controlled input, after the
    // directory modal and its draft hydration have finished.
    await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
    assert.equal(await page.getByRole('textbox',{name:'Session prompt',exact:true}).inputValue(), '为项目整理实施计划，分工审查并给出建议。');
    await click(page.getByRole('button',{name:'Start session',exact:true}));
    await page.waitForURL(/\/session\//); sessionId=new URL(page.url()).pathname.split('/').pop()!;
    await waitFor(runtime,s=>s.state?.codexInputs?.receipts?.at(-1)?.status==='completed','initial native completion');

    const initial = await runtime();
    const branchId = initial.metadata.activeCodexBranchId;
    let projection: any = { currentTurnId: 'presentation-turn' };
    const upload = async (event: Record<string, unknown>) => {
        const mapped = mapCodexMcpMessageToSessionEnvelopes(event, projection);
        projection = mapped;
        const messages = mapped.envelopes.map(envelope => ({ localId: randomUUID(), content: Buffer.from(encrypt(secret, 'legacy', { role: 'session', content: envelope, meta: { sentFrom: 'cli', branchId } })).toString('base64'), role: 'agent' }));
        if (!messages.length) return;
        const response = await fetch(api + '/v3/sessions/' + sessionId + '/messages', { method: 'POST', headers: { ...headers, 'content-type': 'application/json' }, body: JSON.stringify({ messages }) });
        assert(response.ok, 'presentation fixture upload: ' + (response.ok ? 'ok' : await response.text()));
    };
    await upload({ type: 'agent_message', item_id: 'intro', message: '先检查现有实现和故障边界，再安排子任务并核对结果。' });
    await upload({ type: 'plan_update', turn_id: 'presentation-turn', plan: [{ step: '制定方案', status: 'pending' }] });
    await upload({ type: 'plan_update', turn_id: 'presentation-turn', explanation: '按依赖顺序推进', plan: [{ step: '检查现有实现', status: 'completed' }, { step: '核对异常处理', status: 'inProgress' }, { step: '执行回归验证', status: 'pending' }] });
    const collab = { id: 'delegated-task', type: 'collabAgentToolCall', tool: 'wait', status: 'inProgress', senderThreadId: 'parent', receiverThreadIds: ['reviewer', 'validator'], prompt: '检查队列恢复时的边界条件，提供具体文件和复现步骤。'.repeat(12), model: 'gpt-6-astra', reasoningEffort: 'high', agentsStates: {} };
    await upload({ type: 'codex_item', method: 'item/started', item: collab });
    await upload({ type: 'codex_item', method: 'item/completed', item: { ...collab, status: 'completed', agentsStates: { reviewer: { status: 'completed', message: '已核对队列恢复：需要保留失败输入并复用操作标识。' }, validator: { status: 'errored', message: '验证环境暂不可用，需要重新执行。' } } } });
    const search = { id: 'search-sources', type: 'webSearch', query: 'App Server 原生会话与审查协议', results: [{ title: 'Codex App Server', url: 'https://developers.openai.com/codex/app-server', snippet: '原生线程、轮次、审查与流式事件。' }, { title: 'Unsafe source', url: 'javascript:alert(1)' }] };
    await upload({ type: 'codex_item', method: 'item/started', item: search });
    await upload({ type: 'codex_item', method: 'item/completed', item: search });
    await upload({ type: 'codex_item', method: 'item/completed', item: { type: 'plan', id: 'proposal-answer', text: '建议先补齐异常恢复，再进行完整回归。原生规划结果应保留在对话中。' } });
    // The navigation load-state may already be idle while background index requests are active.
    await waitFor(async () => ({ count: pendingRequests.size, quietFor: Date.now() - networkChangedAt }), value => value.count === 0 && value.quietFor >= 400, 'background HTTP requests settle before reload');
    await page.reload();
    await page.getByText('核对异常处理', { exact: true }).waitFor();
    assert.equal(await page.getByRole('list', { name: '任务计划步骤' }).count(), 1);
    assert.equal(await page.getByText('制定方案', { exact: true }).count(), 0);
    await upload({ type: 'plan_update', turn_id: 'presentation-turn', explanation: '正在执行回归验证', plan: [{ step: '检查现有实现', status: 'completed' }, { step: '核对异常处理', status: 'completed' }, { step: '执行回归验证', status: 'inProgress' }] });
    await page.getByText('2 / 3 完成', { exact: true }).waitFor();
    await upload({ type: 'task_complete', turn_id: 'presentation-turn' });
    await page.getByRole('list', { name: '任务计划步骤' }).scrollIntoViewIfNeeded();
    await page.screenshot({ path: join(output, 'task-plan.png'), scale: 'css' });
    await page.getByText('执行失败', { exact: true }).waitFor();
    assert.equal(await page.getByRole('link', { name: /Unsafe source/ }).count(), 0);
    const source = page.getByRole('link', { name: /Codex App Server/ });
    assert.equal(await source.getAttribute('href'), 'https://developers.openai.com/codex/app-server');
    const task = page.locator('.hapla-agent-task');
    await click(task.locator('summary'));
    await task.locator('p').waitFor({ state: 'visible' });
    await click(task.locator('summary'));
    await page.screenshot({ path: join(output, 'normal-progress.png'), scale: 'css' });
    await click(page.getByRole('button', { name: 'Coder 模式', exact: true }));
    assert.equal(await page.getByRole('button', { name: 'Coder 模式', exact: true }).getAttribute('aria-pressed'), 'true');
    await page.getByText('核对异常处理', { exact: true }).waitFor();
    await page.screenshot({ path: join(output, 'coder-progress.png'), scale: 'css' });
    await click(page.getByRole('button', { name: 'Normal 模式', exact: true }));
    // The navigation load-state may already be idle while background index requests are active.
    await waitFor(async () => ({ count: pendingRequests.size, quietFor: Date.now() - networkChangedAt }), value => value.count === 0 && value.quietFor >= 400, 'background HTTP requests settle before reload');
    await page.reload();
    await page.getByText('核对异常处理', { exact: true }).waitFor();
    assert.equal(await page.getByRole('list', { name: '任务计划步骤' }).count(), 1);
    log({ type: 'passed', case: 'normal-coder-plan-agent-source-and-reload' });

    await openSettings(page);
    await page.getByRole('combobox', { name: '工作模式', exact: true }).selectOption('plan');
    await page.getByRole('combobox', { name: '回复长度', exact: true }).selectOption('high');
    await page.screenshot({ path: join(output, 'reply-settings.png'), scale: 'css' });
    await dismiss(page);
    await openSettings(page);
    assert.equal(await page.getByRole('combobox', { name: '工作模式', exact: true }).inputValue(), 'plan');
    await page.getByRole('combobox', { name: '工作模式', exact: true }).selectOption('default');
    await dismiss(page);
    log({ type: 'passed', case: 'settings-change-and-persistence' });

    await openSessionTools();
    await click(page.getByRole('menuitem', { name: '代码审查', exact: true }));
    const review = page.getByRole('region', { name: '代码审查设置', exact: true });
    await review.getByRole('combobox', { name: '审查范围' }).selectOption('custom');
    await review.getByRole('textbox', { name: '审查目标' }).fill('检查异常处理与恢复流程。');
    await context.setOffline(true); await page.waitForTimeout(700);
    await click(review.getByRole('button', { name: '开始审查', exact: true }));
    await review.getByRole('alert').waitFor();
    assert.equal(await review.getByRole('textbox', { name: '审查目标' }).inputValue(), '检查异常处理与恢复流程。');
    await context.setOffline(false); await page.waitForTimeout(2500);
    const previousReview = (await runtime()).state.codexInputs.receipts.at(-1)?.id;
    await click(review.getByRole('button', { name: '开始审查', exact: true }));
    await waitFor(runtime, s => s.state?.codexInputs?.receipts?.at(-1)?.id !== previousReview && s.state?.codexInputs?.receipts?.at(-1)?.status === 'completed', 'native review completes');
    log({ type: 'passed', case: 'offline-review-retains-draft-and-retries-through-native-runtime' });

    const beforeCompact = (await runtime()).state.codexInputs.receipts.at(-1)?.id;
    await openSessionTools();
    await click(page.getByRole('menuitem', { name: '压缩上下文', exact: true }));
    await waitFor(runtime, s => s.state?.codexInputs?.receipts?.at(-1)?.id !== beforeCompact && s.state?.codexInputs?.receipts?.at(-1)?.status === 'completed', 'native compaction completes');
    await send(page, 'AUDIT_CONTINUE_AFTER_COMPACTION');
    assert.equal((await runtime()).metadata.codexThreadId, initial.metadata.codexThreadId);
    await page.getByText('已压缩对话上下文。', { exact: true }).waitFor();
    log({ type: 'passed', case: 'native-compaction-and-next-turn-preserve-thread' });
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.waitForFunction(() => getComputedStyle(document.getElementById('hapla-conversation-surface')!).backgroundColor === 'rgb(33, 33, 33)' && getComputedStyle(document.querySelector('.hapla-workspace-toolbar-shell')!).backgroundColor === 'rgb(33, 33, 33)');
    await openSettings(page);
    await page.getByRole('combobox', { name: '工作模式', exact: true }).waitFor();
    await page.screenshot({ path: join(output, 'dark-settings.png'), scale: 'css' });
    await dismiss(page);
    if (profile !== 'desktop') {
        await page.setViewportSize({ width: 844, height: 390 });
        await openSettings(page);
        const firstControl = page.getByRole('combobox', { name: '工作模式', exact: true });
        await firstControl.scrollIntoViewIfNeeded();
        await firstControl.selectOption('plan');
        const firstBox = await firstControl.boundingBox(); assert(firstBox && firstBox.y >= 56 && firstBox.y + firstBox.height <= 390);
        await page.screenshot({ path: join(output, 'landscape-first-setting.png'), scale: 'css' });
        const control = page.getByRole('combobox', { name: '思考深度', exact: true });
        await control.scrollIntoViewIfNeeded();
        await control.selectOption('medium');
        const box = await control.boundingBox(); assert(box && box.y >= 0 && box.y + box.height <= 390);
        await page.screenshot({ path: join(output, 'landscape-settings.png'), scale: 'css' });
        await dismiss(page);
    }
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    assert.equal(errors.length, 0, errors.join('\n'));
    writeFileSync(join(output, 'result.json'), JSON.stringify({ passed: true, profile, nativeOperations: ['review/start', 'thread/compact/start'], presentationFixtures: ['turn/plan/updated', 'collabAgentToolCall', 'webSearch', 'plan'], scope: 'real browser, encrypted relay and native pinned Codex with local Responses; presentation records supplied as deterministic protocol fixtures' }, null, 2));
} catch(error) { writeFileSync(join(output,'failure-body.txt'),await page.locator('body').innerText()); await page.screenshot({path:join(output,'failure.png')}).catch(()=>{});throw error; }
finally {
    await context.close(); await browser.close(); daemon.kill('SIGTERM');
    // Stop only the synthetic account's native session child.
    if(sessionId) { const data=await runtime().catch(()=>null);if(typeof data?.metadata?.hostPid==='number') try{process.kill(data.metadata.hostPid,'SIGTERM')}catch{} }
    await provider.close();
}
