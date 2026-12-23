import { z } from 'zod';

/** Sent to the owner after one of their Claude tokens is added, renamed, added again, removed, lent or taken back, so open settings pages read them again. */
export const claudeTokensUpdatedEventType = 'claude-tokens.updated';

export const claudeTokensUpdatedEventSchema = z.object({
  id: z.uuid().describe('The Claude token that changed.'),
});
