import { z } from 'zod';

export const CodexQuotaResetRequestSchema = z.object({
    confirmed: z.literal(true),
    expectedAccountKey: z.string().min(32).max(128),
    idempotencyKey: z.string().uuid(),
    creditId: z.string().min(1).max(256).optional(),
}).strict();

export type CodexQuotaResetRequest = z.infer<typeof CodexQuotaResetRequestSchema>;
export type CodexQuotaWindow = { usedPercent: number; windowDurationMins: number | null; resetsAt: number | null };
export type CodexQuotaBucket = {
    id: string;
    name: string | null;
    primary: CodexQuotaWindow | null;
    secondary: CodexQuotaWindow | null;
    credits: { hasCredits: boolean; unlimited: boolean; balance: string | null } | null;
};
export type CodexQuotaSnapshot = {
    fetchedAt: number;
    accountKey: string;
    email: string | null;
    planType: string | null;
    buckets: CodexQuotaBucket[];
    resetCredits: {
        availableCount: number;
        credits: { id: string; expiresAt: number | null }[] | null;
    } | null;
};
export type CodexQuotaResetOutcome = 'reset' | 'alreadyRedeemed' | 'nothingToReset' | 'noCredit';
export type CodexQuotaReadResponse = { success: true; snapshot: CodexQuotaSnapshot } | { success: false; error: string };
export type CodexQuotaResetResponse = {
    success: true;
    outcome: CodexQuotaResetOutcome;
    snapshot?: CodexQuotaSnapshot;
    refreshError?: string;
} | { success: false; error: string };
