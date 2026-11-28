import { z } from 'zod';

import { agentHeartbeatQuestionSchema } from '#src/agents/contracts/agent-heartbeat.ts';
import { needsYouKindSchema } from '#src/agents/definitions/needs-you-kind/needs-you-kind.ts';

const timestampSchema = z.iso.datetime({ offset: true });

/** Where the item's agent is running, read from its session when the item is opened, listed or resolved, so open, listed and resolved items all carry it. The session's own row supplies it, else a subagent's row, which never supplies `machine`. */
export const needsYouWhereSchema = z.object({
  harness: z.string(),
  machine: z
    .string()
    .nullable()
    .describe('The latest machine the session reported.'),
  benchId: z.string().nullable(),
  reporterName: z.string().describe('The name the hooks report as.'),
});

export type NeedsYouWhere = z.infer<typeof needsYouWhereSchema>;

/** Something waiting on a person. Published as `needs-you.opened` and, once resolved, `needs-you.resolved`. */
export const needsYouItemSchema = z.object({
  id: z.uuid(),
  reportedBy: z
    .uuid()
    .describe('The service account principal whose key reported the session.'),
  sessionId: z.string(),
  agentId: z
    .string()
    .nullable()
    .describe('The subagent that asked. `null` for the session itself.'),
  kind: needsYouKindSchema,
  question: agentHeartbeatQuestionSchema
    .nullable()
    .describe(
      'The question exactly as the agent sent it. `null` when it reported needing input without one.',
    ),
  where: needsYouWhereSchema
    .nullable()
    .describe(
      'Where the agent is running. `null` only when the session has no state at all.',
    ),
  openedAt: timestampSchema.describe('When Mission Control raised the item.'),
  resolvedAt: timestampSchema
    .nullable()
    .describe(
      'When a later heartbeat left needs input or the session ended, or a heartbeat showed a lost session responding again. `null` while it is open.',
    ),
});

export type NeedsYouItem = z.infer<typeof needsYouItemSchema>;

export const needsYouItemsSchema = z.object({
  items: z
    .array(needsYouItemSchema)
    .describe('Open items, newest first, at most the 100 newest.'),
});
