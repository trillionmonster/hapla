import { z } from 'zod';

export const codexFollowupModeSchema = z.enum(['steer', 'queue', 'replace']);
export type CodexFollowupMode = z.infer<typeof codexFollowupModeSchema>;
export const codexInterruptTargetSchema = z.object({ epoch: z.string(), threadId: z.string(), turnId: z.string().nullable(), startId: z.string().nullable() });
export type CodexInterruptTarget = z.infer<typeof codexInterruptTargetSchema>;

export const codexReviewTargetSchema = z.discriminatedUnion('type', [
    z.object({ type: z.literal('uncommittedChanges') }).strict(),
    z.object({ type: z.literal('baseBranch'), branch: z.string().trim().min(1).max(512) }).strict(),
    z.object({ type: z.literal('commit'), sha: z.string().trim().min(1).max(512), title: z.string().max(512).nullable().default(null) }).strict(),
    z.object({ type: z.literal('custom'), instructions: z.string().trim().min(1).max(16_000) }).strict(),
]);
export const codexThreadOperationSchema = z.discriminatedUnion('operation', [
    z.object({ operation: z.literal('compact') }).strict(),
    z.object({ operation: z.literal('review'), target: codexReviewTargetSchema }).strict(),
]);
export type CodexThreadOperation = z.infer<typeof codexThreadOperationSchema>;
export const codexThreadOperationRequestSchema = z.object({
    id: z.string().uuid(), epoch: z.string().min(1), threadId: z.string().min(1),
    action: codexThreadOperationSchema,
}).strict();

export const codexInputStateSchema = z.object({
    paused: z.boolean(),
    items: z.array(z.object({ id: z.string(), message: z.string(), revision: z.number(), createdAt: z.number(), error: z.string().optional(), recoveryRequired: z.boolean().optional() })),
    receipts: z.array(z.object({ id: z.string(), status: z.enum(['queued', 'submitting', 'running', 'steered', 'completed', 'interrupted', 'canceled', 'failed']) })).optional(),
});
export type CodexInputState = z.infer<typeof codexInputStateSchema>;

export const codexSideChatSchema = z.object({
    id: z.string(), threadId: z.string().optional(), title: z.string(),
    status: z.enum(['idle', 'running', 'stopping', 'interrupted', 'failed']),
    messages: z.array(z.object({ id: z.string(), role: z.enum(['user', 'assistant']), text: z.string() })),
    error: z.string().optional(),
});
export type CodexSideChat = z.infer<typeof codexSideChatSchema>;
