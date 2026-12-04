import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, writeFileSync, chmodSync, appendFileSync } from 'node:fs';
import { randomBytes, randomUUID } from 'node:crypto';
import { join, resolve } from 'node:path';
import { authGetToken } from '../../packages/hapla-cli/src/api/auth';
import { ApiClient } from '../../packages/hapla-cli/src/api/api';
import { ApiMachineClient } from '../../packages/hapla-cli/src/api/apiMachine';

assert(existsSync('/.dockerenv'), 'Run quota acceptance inside Docker');
assert.equal(process.env.HAPLA_ACCEPTANCE_STACK, 'dev-hapla');
const api = process.env.HAPLA_SERVER_URL!;
assert.equal(new URL(api).hostname, 'server');
const origin = process.env.HAPLA_ACCEPTANCE_WEB_URL ?? 'http://web:8080';
const output = process.env.HAPLA_ACCEPTANCE_OUTPUT ?? '/repo/artifacts/codex-quota';
mkdirSync(output, { recursive: true });
const profile = process.env.PROFILE ?? 'desktop';
const log = (data: object) => { const line = JSON.stringify(data); appendFileSync(join(output, 'actions.ndjson'), line + '\n'); console.log(line); };
const stateFile = join(output, 'native-fixture.json');
writeFileSync(stateFile, JSON.stringify({ used: 7, credits: 4, reads: 0, attempts: 0, receipts: [], failRead: false, resetAt: Math.floor(Date.now() / 1000) + 4 * 86400 }));
const state = () => JSON.parse(readFileSync(stateFile, 'utf8'));
const change = (values: object) => writeFileSync(stateFile, JSON.stringify({ ...state(), ...values }));
const native = resolve('scripts/acceptance/fixtures/codex-quota.cjs'); chmodSync(native, 0o755);
process.env.HAPLA_CODEX_PATH = native;
process.env.HAPLA_QUOTA_FIXTURE_STATE = stateFile;
const secret = randomBytes(32), token = await authGetToken(secret);
const client = await ApiClient.create({ token, encryption: { type: 'legacy', secret } });
const machine = await client.getOrCreateMachine({ machineId: randomUUID(), metadata: { host: 'Quota acceptance executor', platform: 'linux', happyCliVersion: 'acceptance', happyHomeDir: '/tmp/quota-fixture', homeDir: '/workspace' } });
await client.getOrCreateMachine({ machineId: randomUUID(), metadata: { host: 'Offline acceptance executor', platform: 'linux', happyCliVersion: 'acceptance', happyHomeDir: '/tmp/quota-offline-fixture', homeDir: '/workspace' } });
const worker = new ApiMachineClient(token, machine);
worker.setRPCHandlers({ spawnSession: async () => { throw new Error('Quota must not start sessions'); }, stopSession: () => false, requestShutdown() {} });
worker.connect();
const pw = await import(process.env.HAPLA_PLAYWRIGHT_MODULE || '/opt/hapla-browser/node_modules/playwright/index.mjs');
const browser = await pw[profile === 'iphone' ? 'webkit' : 'chromium'].launch({ headless: true, ...(profile === 'iphone' ? {} : { executablePath: process.env.CHROMIUM_PATH, args: ['--no-sandbox'] }) });
const context = await browser.newContext({ ...(profile === 'desktop' ? { viewport: { width: 1280, height: 1000 } } : pw.devices[profile === 'iphone' ? 'iPhone 13' : 'Pixel 7']), locale: 'zh-CN', timezoneId: 'Asia/Shanghai', recordVideo: { dir: join(output, 'video') } });
await context.addInitScript(({ token, secret }) => localStorage.setItem('auth_credentials', JSON.stringify({ token, secret })), { token, secret: secret.toString('base64url') });
const page = await context.newPage(); page.setDefaultTimeout(30_000);
const errors: string[] = [], results: string[] = [];
page.on('pageerror', error => errors.push(error.message));
let reads = 0;
page.on('websocket', value => value.on('framesent', frame => { if (typeof frame.payload === 'string' && frame.payload.includes(':codex-quota-read')) reads++; }));
const click = (locator: any) => profile === 'desktop' ? locator.click() : locator.tap();
const passed = async (name: string) => { assert.deepEqual(errors, []); results.push(name); await page.screenshot({ path: join(output, name + '.png'), scale: 'css' }); log({ name, passed: true }); };
try {
    await page.goto(origin + '/settings');
    await click(page.getByText('Codex 额度', { exact: true }));
    await page.getByText('剩余 93%', { exact: true }).waitFor();
    await page.getByText('剩余 82%', { exact: true }).waitFor();
    await page.getByText('可用重置机会：4 次', { exact: true }).waitFor();
    assert((await page.getByTestId('codex-quota-panel').innerText()).includes('1234.50'));
    await passed('01-actual-native-quota');

    await click(page.getByRole('button', { name: '重置 Codex 额度', exact: true }));
    await page.getByText('确认重置 Codex 额度？', { exact: true }).waitFor();
    // React Native's fade begins at opacity zero, which Playwright still calls visible.
    await page.waitForFunction(() => {
        const title = Array.from(document.querySelectorAll('div')).find(node => node.textContent === '确认重置 Codex 额度？');
        if (!title) return false;
        for (let node: Element | null = title; node; node = node.parentElement) if (Number(getComputedStyle(node).opacity) < 0.99) return false;
        const rect = title.getBoundingClientRect();
        return rect.top >= 0 && rect.bottom <= innerHeight;
    });
    assert.equal(state().attempts, 0);
    await passed('02-confirmation-before-consumption');
    await click(page.getByRole('button', { name: '取消', exact: true }));
    assert.equal(state().attempts, 0);

    const before = state().reads;
    await click(page.getByRole('button', { name: '刷新 Codex 额度', exact: true }));
    await page.getByText('剩余 93%', { exact: true }).waitFor();
    await page.waitForFunction(() => document.querySelector('[aria-label="刷新 Codex 额度"]')?.getAttribute('aria-disabled') !== 'true');
    assert(state().reads > before);
    await passed('03-cancel-and-force-refresh');

    await click(page.getByRole('button', { name: '重置 Codex 额度', exact: true }));
    await click(page.getByRole('button', { name: '确认并消耗 1 次', exact: true }));
    await page.getByText('额度已重置，已消耗 1 次重置机会。', { exact: true }).waitFor();
    await page.getByText('可用重置机会：3 次', { exact: true }).waitFor();
    assert.equal(state().attempts, 1);
    assert.equal(await page.getByText('剩余 100%', { exact: true }).count(), 2);
    await passed('04-confirmed-native-reset-and-refetch');

    change({ failRead: true });
    await click(page.getByRole('button', { name: '刷新 Codex 额度', exact: true }));
    await page.getByText(/数据已过期/).waitFor();
    assert(await page.getByRole('button', { name: '重置 Codex 额度', exact: true }).isDisabled());
    await passed('05-failure-retains-stale-values');
    change({ failRead: false });
    await click(page.getByRole('button', { name: '刷新 Codex 额度', exact: true }));
    await page.getByText(/数据已过期/).waitFor({ state: 'hidden' });
    await passed('06-refresh-retry-recovers');

    await click(page.getByText('Offline acceptance executor', { exact: true }).last());
    await page.getByText('执行器离线，重新连接后可刷新或重置。', { exact: true }).waitFor();
    assert.equal(await page.getByText('剩余 100%', { exact: true }).count(), 0);
    assert(await page.getByRole('button', { name: '重置 Codex 额度', exact: true }).isDisabled());
    await passed('07-machine-isolation-and-offline');
    await click(page.getByText('Quota acceptance executor', { exact: true }).last());
    await page.getByText('可用重置机会：3 次', { exact: true }).waitFor();

    if (profile === 'desktop') {
        await click(page.getByRole('button', { name: '刷新 Codex 额度', exact: true }));
        await page.waitForFunction(() => document.querySelector('[aria-label="刷新 Codex 额度"]')?.getAttribute('aria-disabled') !== 'true');
        const previous = reads;
        log({ name: 'waiting-for-one-minute-auto-refresh' });
        await page.waitForTimeout(59_000);
        assert.equal(reads, previous);
        const deadline = Date.now() + 10_000;
        while (reads === previous && Date.now() < deadline) await page.waitForTimeout(250);
        assert(reads > previous);
        await passed('08-one-minute-auto-refresh');
    }
    await page.emulateMedia({ colorScheme: 'dark' });
    if (profile !== 'desktop') await page.setViewportSize({ width: 844, height: 390 });
    await page.getByRole('button', { name: '重置 Codex 额度', exact: true }).scrollIntoViewIfNeeded();
    const button = await page.getByRole('button', { name: '重置 Codex 额度', exact: true }).boundingBox();
    assert(button && button.height >= 44 && button.y >= 0 && button.y + button.height <= page.viewportSize()!.height);
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await passed('09-dark-and-responsive-controls');
    await page.goto(origin + '/settings/defaults');
    await page.getByText(/Choose how new conversations start|选择新对话的起始配置/).waitFor();
    await page.goto(origin + '/settings/skills');
    await page.getByText('Catalogs come directly from each installed CLI. Codex skills can be enabled or disabled here.', { exact: true }).waitFor();
    await passed('10-lazy-settings-navigation');
    assert.equal(state().attempts, 1);
    writeFileSync(join(output, 'result.json'), JSON.stringify({ profile, passed: results, errors, nativeResetAttempts: state().attempts, nativeReads: state().reads }, null, 2));
} catch (error) {
    await page.screenshot({ path: join(output, 'failure.png'), scale: 'css' });
    writeFileSync(join(output, 'failure.txt'), await page.locator('body').innerText());
    throw error;
} finally {
    worker.shutdown();
    await context.close(); await browser.close();
}
// The daemon client can leave transport retry timers; this one-shot runner is done.
process.exit(0);
