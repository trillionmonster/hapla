import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, appendFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { authGetToken } from '../../packages/hapla-cli/src/api/auth';
import { ApiClient } from '../../packages/hapla-cli/src/api/api';
assert(existsSync('/.dockerenv'));
assert.equal(process.env.HAPLA_ACCEPTANCE_STACK, 'dev-hapla');
assert.equal(new URL(process.env.HAPLA_SERVER_URL!).hostname, 'server');
const profile = process.env.PROFILE ?? 'desktop';
const output = process.env.HAPLA_ACCEPTANCE_OUTPUT ?? `/repo/artifacts/agent-settings/${profile}`;
mkdirSync(output, { recursive: true });
const log = (value: object) => { const line = JSON.stringify({ at: new Date().toISOString(), ...value }); appendFileSync(join(output, 'actions.ndjson'), line + '\n'); console.log(line); };
const secret = randomBytes(32), token = await authGetToken(secret);
const api = await ApiClient.create({ token, encryption: { type: 'legacy', secret } });
const machineId = randomUUID();
const path = '/workspace/agent-settings-' + randomUUID().slice(0, 8); mkdirSync(path);
const catalog = [{ code: 'gpt-6-astra', value: 'GPT 6 Astra', supportedEffortLevels: ['low','medium','high'], defaultEffortLevel: 'high', supportedServiceTiers: ['fast'] }];
const machineRecord = await api.getOrCreateMachine({ machineId, metadata: { host: 'dev-hapla', platform: 'linux', happyCliVersion: '1.1.7', homeDir: '/home/node', happyHomeDir: path, happyLibDir: '/repo/packages/hapla-cli', cliAvailability: { codex: true, claude: true, antigravity: true, detectedAt: Date.now() }, cliCapabilities: { discoveredAt: Date.now(), codex: { version: '0.159.0', models: catalog, skills: [] }, claude: { version: 'fixture', models: [{ ...catalog[0], code: 'claude-test', value: 'Claude test' }], skills: [] } } } as any });
const machine = api.machineSyncClient(machineRecord); machine.connect();
const acp: any = { sessionId: 'native-opaque', protocolVersion: 1, busy: false, capabilities: {}, followupMode: 'queue', permissionMode: 'default',
    configOptions: [
        { id: 'native/model', category: 'model', name: 'Model', type: 'select', currentValue: 'neon', options: ['Gemini 4 Neon','Gemini 4 Carbon','Gemini 4 Hydrogen','Gemini 4 Ion','Gemini 4 Argon','Claude Opus 5.5','Claude Sonnet 5.5'].map((name, i) => ({ value: i ? 'model-' + i : 'neon', name })) },
        { id: 'native/thinking', category: 'thought_level', name: 'Thinking Level', type: 'select', currentValue: 'high', options: ['low','medium','high','extra'].map(value => ({ value, name: value })) },
        { id: 'native/mode', category: 'mode', name: 'Mode', type: 'select', currentValue: 'default', options: [{ value: 'default', name: '执行' },{ value: 'plan', name: '规划' }] },
    ], commands: [{ name: 'plan', description: 'Plan a task' }],
};
machine.rpcHandlerManager.registerHandler('get-antigravity-settings', async () => structuredClone({ configOptions: acp.configOptions, modes: acp.modes, permissionMode: 'default' }));
const sessions: Record<string, any> = {};
for (const provider of ['antigravity', 'codex', 'claude']) {
    const record = await api.getOrCreateSession({ tag: randomUUID(), metadata: { name: '设置验收 ' + provider, path, host: 'dev-hapla', homeDir: '/home/node', version: '1.1.7', os: 'linux', flavor: provider, machineId, ...(provider === 'antigravity' ? { acp } : { models: catalog }) } as any, state: {} });
    assert(record); sessions[provider] = api.sessionSyncClient(record);
}
let rejectOnce = true;
sessions.antigravity.rpcHandlerManager.registerHandler('acp-config', async (params: any) => {
    assert(['native/model', 'native/thinking', 'native/mode'].includes(params.id));
    if (rejectOnce) { rejectOnce = false; throw new Error('设置暂时失败，请重试'); }
    const option = acp.configOptions.find((item: any) => item.id === params.id); assert(option.options.some((item: any) => item.value === params.value)); option.currentValue = params.value;
    sessions.antigravity.updateMetadata((metadata: any) => ({ ...metadata, acp: structuredClone(acp) }));
    return { success: true };
});
let rejectDeliveryOnce = true;
sessions.antigravity.rpcHandlerManager.registerHandler('acp-followup-mode', async (params: any) => { if (rejectDeliveryOnce) { rejectDeliveryOnce = false; throw new Error('发送方式暂时失败，请重试'); } acp.followupMode = params.mode; sessions.antigravity.updateMetadata((metadata: any) => ({ ...metadata, acp: structuredClone(acp) })); return { success: true }; });
sessions.antigravity.rpcHandlerManager.registerHandler('acp-permission-mode', async (params: any) => { assert(['default', 'yolo'].includes(params.mode)); acp.permissionMode = params.mode; sessions.antigravity.updateMetadata((metadata: any) => ({ ...metadata, acp: structuredClone(acp) })); return { success: true }; });
const heartbeat = setInterval(() => Object.values(sessions).forEach(session => session.keepAlive(false, 'remote')), 1000);
Object.values(sessions).forEach(session => session.keepAlive(false, 'remote'));
const deadline = Date.now() + 30_000;
while (true) {
    const data = await (await fetch(process.env.HAPLA_SERVER_URL + '/v1/machines', { headers: { authorization: 'Bearer ' + token } })).json();
    if ((Array.isArray(data) ? data : data.machines ?? []).some((row: any) => row.id === machineId && row.active)) break;
    assert(Date.now() < deadline); await new Promise(resolve => setTimeout(resolve, 100));
}
const pw = await import(process.env.HAPLA_PLAYWRIGHT_MODULE ?? '/opt/hapla-browser/node_modules/playwright/index.mjs');
const browser = await pw[profile === 'iphone' ? 'webkit' : 'chromium'].launch({ headless: true, ...(profile === 'iphone' ? {} : { args: ['--no-sandbox'] }) });
const context = await browser.newContext({ ...(profile === 'desktop' ? { viewport: { width: 1600, height: 900 } } : pw.devices[profile === 'iphone' ? 'iPhone 13' : 'Pixel 7']), locale: 'zh-CN', colorScheme: 'dark', recordVideo: { dir: join(output, 'video') } });
await context.addInitScript(({ token, secret }) => localStorage.setItem('auth_credentials', JSON.stringify({ token, secret })), { token, secret: secret.toString('base64url') });
const page = await context.newPage(); page.setDefaultTimeout(20_000);
const errors: string[] = []; page.on('pageerror', e => errors.push(e.message));
const click = (locator: any) => profile === 'desktop' ? locator.click() : locator.tap();
const origin = process.env.HAPLA_ACCEPTANCE_WEB_URL ?? 'http://web:8080';
const panel = () => page.getByLabel('会话设置面板', { exact: true });
async function open() {
    const direct = page.getByRole('button', { name: 'Open session settings', exact: true });
    await direct.or(page.getByRole('button', { name: '更多输入操作', exact: true })).first().waitFor();
    if (await direct.isVisible()) await click(direct);
    else { await click(page.getByRole('button', { name: '更多输入操作', exact: true })); await click(page.getByRole('menuitem', { name: 'Open session settings', exact: true })); }
    await panel().waitFor();
}
async function close() { await click(page.getByRole('button', { name: '关闭会话设置', exact: true })); await panel().waitFor({ state: 'hidden' }); }
const shot = async (name: string) => {
    // Adaptive React Native styles and browser media rules settle separately.
    await page.waitForFunction(() => {
        const dark = matchMedia('(prefers-color-scheme: dark)').matches;
        const surface = getComputedStyle(document.documentElement).getPropertyValue('--colors-surface').trim().toLowerCase();
        if (surface !== (dark ? '#212121' : '#ffffff')) return false;
        const header = document.querySelector('[data-testid="navigation-header"]');
        if (header) {
            const channels = getComputedStyle(header).backgroundColor.match(/\d+/g)?.slice(0, 3).map(Number);
            if (!channels?.every(value => dark ? value < 80 : value > 200)) return false;
        }
        const selectedAgentText = document.querySelector('[role="radiogroup"][aria-label="选择 Agent"] [role="radio"][aria-checked="true"] [dir="auto"]');
        if (selectedAgentText) {
            const channels = getComputedStyle(selectedAgentText).color.match(/\d+/g)?.slice(0, 3).map(Number);
            if (!channels?.every(value => dark ? value > 200 : value < 50)) return false;
        }
        return [...document.querySelectorAll('[data-testid="session-list-row"]')].every(row => {
            const channels = getComputedStyle(row).backgroundColor.match(/\d+/g)?.slice(0, 3).map(Number);
            return channels?.length === 3 && channels.every(value => dark ? value < 80 : value > 200);
        });
    });
    return page.screenshot({ path: join(output, name + '.png'), fullPage: true });
};
async function bounds() {
    await page.waitForTimeout(200);
    const box = (await panel().boundingBox())!; const input = (await page.locator('[id^="hapla-composer-"] textarea').boundingBox())!;
    assert(box.x >= 0 && box.x + box.width <= page.viewportSize()!.width + 1 && box.width <= 421, 'Panel remains within viewport and has bounded width');
    assert(box.y >= 80 && box.y + box.height <= input.y + 1, 'Panel remains between header and composer');
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'No horizontal overflow');
    log({ type: 'bounds', box, input });
}
try {
    let deliveryFailureChecked = false;
    // Navigate through the retained app router, so stale state from the prior provider can be observed.
    for (const provider of ['antigravity', 'codex', 'claude', 'antigravity']) {
        if (page.url() === 'about:blank') await page.goto(origin + '/session/' + sessions[provider].sessionId);
        else {
            const link = page.getByText('设置验收 ' + provider, { exact: true }).first();
            if (profile === 'desktop' && await link.isVisible()) await click(link);
            else { await page.evaluate((url: string) => { history.pushState(null, '', url); dispatchEvent(new PopStateEvent('popstate')); }, '/session/' + sessions[provider].sessionId); }
        }
        await page.waitForURL('**/session/' + sessions[provider].sessionId);
        await page.getByRole('button', { name: 'Open session settings', exact: true }).or(page.getByRole('button', { name: '更多输入操作', exact: true })).first().waitFor();
        if (profile === 'desktop') assert.equal(await page.getByTestId('session-list-row').count(), 3, 'Inspect the rendered sidebar rows');
        await open(); await page.locator(`section[data-agent="${provider}"]`).waitFor();
        assert.equal(await page.locator('.hapla-agent-settings').count(), 1);
        assert.equal(await page.getByRole('button', { name: 'Antigravity 设置与命令', exact: true }).count(), 0);
        if (provider === 'antigravity') {
            assert.equal(await page.getByRole('combobox', { name: '模型', exact: true }).inputValue(), acp.configOptions[0].currentValue);
            assert.equal(await page.getByRole('combobox').count(), 4);
            assert.equal(await page.getByRole('combobox', { name: '运行中发送', exact: true }).count(), 0);
            assert.equal(await page.getByText('Antigravity permissions', { exact: true }).count(), 0);
            assert.equal(await page.getByRole('combobox', { name: '回复长度', exact: true }).count(), 0);
        } else {
            assert.equal(await page.getByRole('combobox', { name: '运行中发送', exact: true }).count(), 0);
            assert.equal(await page.getByRole('combobox', { name: '执行权限', exact: true }).count(), 1);
            assert.equal(await page.getByRole('combobox', { name: '工作模式', exact: true }).count(), provider === 'codex' ? 1 : 0);
        }
        await bounds(); await shot(provider + '-dark'); await close(); log({ type: 'switch-verified', provider });
        if (provider === 'antigravity' || provider === 'codex') {
            assert.equal(await page.locator('.hapla-followup-toolbar').count(), 1);
            await click(page.getByRole('button', { name: '选择发送方式', exact: true }));
            assert.equal(await page.getByRole('menuitemradio').count(), provider === 'antigravity' ? 2 : 4);
            await page.getByRole('menu', { name: '发送方式', exact: true }).evaluate(async (menu: HTMLElement) => {
                await Promise.all(menu.getAnimations().map(animation => animation.finished));
                const box = menu.getBoundingClientRect();
                if (box.x < 0 || box.right > innerWidth || box.y < 0 || box.bottom > innerHeight || !menu.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2))) throw new Error('Delivery menu is clipped or covered');
            });
            await shot(provider + '-delivery-menu');
            if (provider === 'antigravity' && !deliveryFailureChecked) {
                const draft = page.locator('[id^="hapla-composer-"] textarea').first();
                if (profile === 'iphone') await draft.pressSequentially('Keep this draft'); else await draft.fill('Keep this draft');
                await click(page.getByRole('menuitemradio', { name: '补充当前任务', exact: true }));
                await page.getByRole('alert').filter({ hasText: '发送方式暂时失败' }).waitFor();
                assert.equal(await draft.inputValue(), 'Keep this draft');
                assert.equal(await page.getByRole('menuitemradio', { name: '排队下一轮', exact: true }).getAttribute('aria-checked'), 'true');
                await click(page.getByRole('menuitemradio', { name: '补充当前任务', exact: true }));
                await page.getByRole('menu', { name: '发送方式', exact: true }).waitFor({ state: 'hidden' });
                assert.equal(await draft.inputValue(), 'Keep this draft'); assert.equal(acp.followupMode, 'steer');
                await draft.fill(''); deliveryFailureChecked = true;
                log({ type: 'delivery-failure-preserves-draft-and-selection-retry-verified' });
            } else await page.keyboard.press('Escape');
            if (provider === 'codex') {
                await click(page.getByRole('button', { name: '选择发送方式', exact: true }));
                await click(page.getByRole('menuitemradio', { name: '旁问 BTW', exact: true }));
                const draft = page.locator('[id^="hapla-composer-"] textarea').first();
                await draft.fill('Keep side destination');
                const viewport = page.viewportSize()!;
                await page.setViewportSize({ width: 1000, height: 360 });
                await page.getByRole('complementary', { name: '旁问侧栏', exact: true }).waitFor();
                assert.equal(await draft.getAttribute('placeholder'), '向旁问发送消息…');
                assert.equal(await draft.inputValue(), 'Keep side destination');
                await page.setViewportSize(viewport);
                await click(page.getByRole('button', { name: '收起旁问', exact: true }));
                await draft.fill('');
                log({ type: 'codex-side-draft-destination-survives-responsive-remount' });
            }
            if (profile !== 'desktop') {
                await click(page.getByRole('button', { name: '更多输入操作', exact: true }));
                assert.equal(await page.getByRole('menuitem', { name: '新分支', exact: true }).count(), provider === 'codex' ? 1 : 0);
                await page.keyboard.press('Escape');
            }
        }
    }
    await open();
    await page.getByRole('combobox', { name: '模型', exact: true }).selectOption('model-5');
    await page.getByRole('alert').filter({ hasText: '设置暂时失败' }).waitFor();
    assert.equal(await page.getByRole('combobox', { name: '模型', exact: true }).inputValue(), 'neon');
    await page.getByRole('combobox', { name: '模型', exact: true }).selectOption('model-5');
    await page.waitForFunction(() => (document.querySelector('select[aria-label="模型"]') as HTMLSelectElement)?.value === 'model-5');
    await close(); await page.reload(); await open();
    assert.equal(await page.getByRole('combobox', { name: '模型', exact: true }).inputValue(), 'model-5');
    await page.emulateMedia({ colorScheme: 'light' }); await shot('antigravity-light');
    if (profile !== 'desktop') {
        await close(); await page.setViewportSize({ width: 844, height: 390 }); await open(); await bounds();
        await page.getByRole('combobox', { name: '模型', exact: true }).scrollIntoViewIfNeeded();
        await page.getByRole('combobox', { name: '模型', exact: true }).selectOption('neon');
        await page.waitForFunction(() => (document.querySelector('select[aria-label="模型"]') as HTMLSelectElement)?.value === 'neon');
        await shot('landscape-settings');
    }
    await close();
    if (profile !== 'desktop') await page.setViewportSize(pw.devices[profile === 'iphone' ? 'iPhone 13' : 'Pixel 7'].viewport);
    await page.goto(origin + '/new');
    // Every supported agent must be selectable and configurable before the first prompt.
    const providerNames = { codex: 'Codex', antigravity: 'Antigravity', claude: 'Claude Code' };
    for (const provider of ['codex', 'antigravity', 'claude'] as const) {
        const choose = page.getByRole('radio', { name: providerNames[provider], exact: true });
        await choose.waitFor(); await click(choose);
        await page.locator(`.hapla-agent-settings.is-embedded[data-agent="${provider}"]`).waitFor();
        assert.equal(await page.getByRole('button', { name: 'Open session settings', exact: true }).count(), 0, 'No second configuration entry in the composer');
        if (provider === 'codex') {
            await page.getByRole('combobox', { name: '模型', exact: true }).selectOption('gpt-6-astra');
            await page.getByRole('combobox', { name: '思考深度', exact: true }).selectOption('high');
            await page.getByRole('combobox', { name: '工作模式', exact: true }).selectOption('plan');
        }
        if (provider === 'antigravity') {
            await page.getByRole('combobox', { name: '模型', exact: true }).waitFor();
            assert.equal(await page.getByRole('combobox').count(), 4);
            await page.getByRole('combobox', { name: '模型', exact: true }).selectOption('model-5');
            await page.getByRole('combobox', { name: '思考深度', exact: true }).selectOption('low');
            await page.getByRole('combobox', { name: '执行权限', exact: true }).selectOption('yolo');
            assert.equal(await page.getByRole('combobox', { name: '模型', exact: true }).inputValue(), 'model-5');
        }
        const settings = (await page.locator('.hapla-agent-settings').boundingBox())!;
        const composer = (await page.getByRole('textbox', { name: 'Session prompt', exact: true }).boundingBox())!;
        assert(settings.y + settings.height <= composer.y + 1, 'Setup and composer share a single vertical flow');
        await shot('new-' + provider);
        await page.emulateMedia({ colorScheme: 'dark' }); await shot('new-' + provider + '-dark'); await page.emulateMedia({ colorScheme: 'light' });
    }
    await click(page.getByRole('radio', { name: 'Codex', exact: true }));
    assert.equal(await page.getByRole('combobox', { name: '模型', exact: true }).inputValue(), 'gpt-6-astra');
    assert.equal(await page.getByRole('combobox', { name: '思考深度', exact: true }).inputValue(), 'high');
    assert.equal(await page.getByRole('combobox', { name: '工作模式', exact: true }).inputValue(), 'plan');
    await page.reload();
    await page.getByRole('combobox', { name: '模型', exact: true }).waitFor();
    assert.equal(await page.getByRole('combobox', { name: '工作模式', exact: true }).inputValue(), 'plan');
    await click(page.getByRole('radio', { name: 'Antigravity', exact: true }));
    assert.equal(await page.getByRole('combobox', { name: '思考深度', exact: true }).inputValue(), 'low');
    assert.equal(await page.getByRole('combobox', { name: '执行权限', exact: true }).inputValue(), 'yolo');
    // Defaults use the same controls and retain each agent's own configuration.
    await page.goto(origin + '/settings/defaults');
    await click(page.getByRole('radio', { name: 'Codex', exact: true }));
    await page.getByRole('combobox', { name: '模型', exact: true }).selectOption('gpt-6-astra');
    await page.getByRole('combobox', { name: '思考深度', exact: true }).selectOption('high');
    await page.getByRole('combobox', { name: '工作模式', exact: true }).selectOption('plan');
    await click(page.getByRole('radio', { name: 'Antigravity', exact: true }));
    await page.getByRole('combobox', { name: '模型', exact: true }).selectOption('model-3');
    await page.getByRole('combobox', { name: '思考深度', exact: true }).selectOption('medium');
    await page.getByRole('combobox', { name: '执行权限', exact: true }).selectOption('yolo');
    await shot('defaults-antigravity');
    await click(page.getByRole('radio', { name: 'Codex', exact: true }));
    assert.equal(await page.getByRole('combobox', { name: '模型', exact: true }).inputValue(), 'gpt-6-astra');
    assert.equal(await page.getByRole('combobox', { name: '工作模式', exact: true }).inputValue(), 'plan');
    await shot('defaults-codex');
    assert.equal(errors.length, 0, errors.join('\n'));
    log({ type: 'passed', profile, checks: ['automatic provider switch', 'one settings panel', 'native configuration and error retry', 'reload persistence', 'new-session agent switch', 'dark and light', 'viewport bounds and landscape edit'] });
    writeFileSync(join(output, 'result.json'), JSON.stringify({ passed: true, profile, errors }, null, 2));
} catch (error) { await page.screenshot({ path: join(output, 'failure.png'), fullPage: true }).catch(() => {}); writeFileSync(join(output, 'failure-body.txt'), await page.locator('body').innerText()); log({ type: 'failed', error: String(error) }); throw error; }
finally { clearInterval(heartbeat); await context.close(); await browser.close(); Object.values(sessions).forEach(session => session.close()); machine.shutdown(); }
process.exit(0);
