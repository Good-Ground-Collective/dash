import { z } from 'zod';

/** Mission Control's code for a server that has no secret to seal Claude tokens with. */
export const claudeTokensUnavailableCode = 'CLAUDE_TOKENS_UNAVAILABLE';

/** A Claude token as Mission Control answers it, which never includes its value. */
export const claudeTokenSchema = z.object({
  id: z.uuid(),
  label: z.string(),
  lastFour: z.string(),
  broken: z.boolean(),
  lentTo: z.array(z.object({ agentProfileId: z.uuid() })),
});

export type ClaudeToken = z.infer<typeof claudeTokenSchema>;

export const claudeTokenListSchema = z.object({
  tokens: z.array(claudeTokenSchema),
});

export const agentNameListSchema = z.object({
  profiles: z.array(z.object({ id: z.uuid(), name: z.string() })),
});

/** A Claude token with the names of the agents it is lent to, `null` when they couldn't be read. */
export type ListedClaudeToken = ClaudeToken & { agentNames: string[] | null };
