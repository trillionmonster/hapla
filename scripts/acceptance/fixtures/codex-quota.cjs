#!/usr/bin/env node
// Deterministic native protocol boundary, never a real provider or credential.
const fs = require('node:fs');
if (process.argv.includes('--version')) { console.log('codex-cli 0.159.0'); process.exit(0); }
const file = process.env.HAPLA_QUOTA_FIXTURE_STATE;
const rl = require('node:readline').createInterface({ input: process.stdin });
rl.on('line', line => {
    const message = JSON.parse(line);
    if (message.id == null) return;
    const state = JSON.parse(fs.readFileSync(file, 'utf8'));
    let result;
    let error;
    switch (message.method) {
        case 'initialize': result = { userAgent: 'quota-fixture' }; break;
        case 'account/read': result = { account: { type: 'chatgpt', email: 'quota@example.test', planType: 'pro' } }; break;
        case 'account/rateLimits/read':
            state.reads++;
            if (state.failRead) { error = { code: -32000, message: 'quota fixture read failed' }; break; }
            result = {
                accountId: 'fixture-quota-account',
                rateLimits: {
                    limitId: 'codex',
                    primary: { usedPercent: state.used, windowDurationMins: 10080, resetsAt: state.resetAt },
                    secondary: { usedPercent: state.used ? 18 : 0, windowDurationMins: 300, resetsAt: state.resetAt - 3600 },
                    credits: { hasCredits: true, unlimited: false, balance: '1234.50' },
                },
                rateLimitResetCredits: { availableCount: state.credits, credits: null },
            };
            break;
        case 'account/rateLimitResetCredit/consume':
            state.attempts++;
            const key = message.params.idempotencyKey;
            if (state.receipts.includes(key)) result = { outcome: 'alreadyRedeemed' };
            else { state.receipts.push(key); state.credits--; state.used = 0; result = { outcome: 'reset' }; }
            break;
        case 'model/list': result = { data: [], nextCursor: null }; break;
        case 'skills/list': result = { data: [] }; break;
        case 'skills/extraRoots/set': result = {}; break;
        default: error = { code: -32601, message: 'method not found' };
    }
    fs.writeFileSync(file, JSON.stringify(state));
    process.stdout.write(JSON.stringify({ id: message.id, ...(error ? { error } : { result }) }) + '\n');
});
