import type { CodexQuotaReadResponse, CodexQuotaResetRequest, CodexQuotaResetResponse } from '@hapla/wire';
import { apiSocket } from './apiSocket';

export function readCodexQuota(machineId: string, force = false) {
    return apiSocket.machineRPC<CodexQuotaReadResponse, { force: boolean }>(machineId, 'codex-quota-read', { force }, 45_000);
}

export function resetCodexQuota(machineId: string, request: CodexQuotaResetRequest) {
    return apiSocket.machineRPC<CodexQuotaResetResponse, CodexQuotaResetRequest>(machineId, 'codex-quota-reset', request, 45_000);
}
