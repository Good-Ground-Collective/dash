import { z } from 'zod';

const timestampSchema = z.iso.datetime({ offset: true });

const labelSchema = z
  .string()
  .trim()
  .min(1)
  .max(100)
  .describe(
    'What the owner calls the token: 1 to 100 characters after trimming.',
  );

const tokenSchema = z
  .string()
  .min(20, 'is too short to be a Claude token')
  .max(4096)
  .regex(/^\S+$/u, 'must not be empty or contain whitespace')
  .describe(
    'A Claude Code OAuth token, as `claude setup-token` prints it. It is stored sealed and never returned.',
  );

export const rateLimitStatuses = [
  'allowed',
  'allowed_warning',
  'rejected',
] as const;

export const newClaudeTokenSchema = z.object({
  label: labelSchema,
  token: tokenSchema,
});

export type NewClaudeToken = z.infer<typeof newClaudeTokenSchema>;

export const claudeTokenRenameSchema = z.object({ label: labelSchema });

export const claudeTokenValueSchema = z.object({ token: tokenSchema });

export const claudeTokenParamsSchema = z.object({ id: z.uuid() });

export const claudeTokenViewSchema = z.object({
  id: z.uuid(),
  label: z.string(),
  lastFour: z.string(),
  broken: z
    .boolean()
    .describe('Whether the token stopped working and must be added again.'),
  brokenReason: z.string().nullable(),
  fiveHour: z
    .object({
      utilization: z.number().min(0).max(1).nullable(),
      resetsAt: timestampSchema.nullable(),
      status: z.enum(rateLimitStatuses).nullable(),
      observedAt: timestampSchema,
    })
    .nullable()
    .describe(
      'The latest reading of the 5-hour rate limit, or null before the first one. After a rejection by another limit, status is `rejected`, resetsAt is when that limit resets and utilization is still the 5-hour one.',
    ),
  lastUsedAt: timestampSchema.nullable(),
  lentTo: z
    .array(z.object({ agentProfileId: z.uuid(), pinned: z.boolean() }))
    .describe(
      'The agent profiles of the active workspace the token is lent to.',
    ),
});

export type ClaudeTokenView = z.infer<typeof claudeTokenViewSchema>;

export const claudeTokenListSchema = z.object({
  tokens: z.array(claudeTokenViewSchema).describe('Oldest first.'),
});
