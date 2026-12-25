import { z } from 'zod';

/** Mission Control's code for a server that has no secret to seal Claude tokens with. */
export const claudeTokensUnavailableCode = 'CLAUDE_TOKENS_UNAVAILABLE';

/** The latest reading of a token's 5-hour rate limit. */
export const fiveHourReadingSchema = z.object({
  utilization: z
    .number()
    .nullable()
    .describe('The share of the window used, where 1 is all of it.'),
  resetsAt: z.iso.datetime({ offset: true }).nullable(),
  status: z.enum(['allowed', 'allowed_warning', 'rejected']).nullable(),
  observedAt: z.iso.datetime({ offset: true }),
});

export type FiveHour = z.infer<typeof fiveHourReadingSchema>;

/** A Claude token as Mission Control answers it, which never includes its value. */
export const claudeTokenSchema = z.object({
  id: z.uuid(),
  label: z.string(),
  lastFour: z.string(),
  broken: z.boolean(),
  fiveHour: fiveHourReadingSchema.nullable(),
  lastUsedAt: z.iso.datetime({ offset: true }).nullable(),
  lentTo: z.array(z.object({ agentProfileId: z.uuid(), pinned: z.boolean() })),
});

export type ClaudeToken = z.infer<typeof claudeTokenSchema>;

export const claudeTokenListSchema = z.object({
  tokens: z.array(claudeTokenSchema),
});

/** `PUT /api/agent-profiles/:id/claude-tokens`: every token lent to one agent. */
export const agentTokenLoansSchema = z.object({
  tokens: z.array(z.object({ claudeTokenId: z.uuid(), pinned: z.boolean() })),
});

export type AgentTokenLoan = z.infer<
  typeof agentTokenLoansSchema
>['tokens'][number];

export const agentNameListSchema = z.object({
  profiles: z.array(z.object({ id: z.uuid(), name: z.string() })),
});

/** A Claude token with the names of the agents it is lent to, `null` when they couldn't be read. */
export type ListedClaudeToken = ClaudeToken & { agentNames: string[] | null };
