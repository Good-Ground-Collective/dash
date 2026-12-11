import { z } from 'zod';

import { jsonLineSchema } from '#src/contracts/json-line.js';

/** What a waiting permission hook leaves on disk so a later `PostToolUse` can tell which prompt its tool call settled. */
export const pendingPermissionRecordSchema = jsonLineSchema.pipe(
  z.object({
    fingerprint: z.string().min(1),
    pid: z
      .int()
      .positive()
      .describe(
        'The waiting hook process. A record whose process has gone is stale.',
      ),
    agentId: z
      .string()
      .min(1)
      .optional()
      .describe(
        'The subagent the prompt is for; absent for the main agent. Only a notification for this agent, or one that names none, can yield to the ask.',
      ),
  }),
);

export type PendingPermissionRecord = z.output<
  typeof pendingPermissionRecordSchema
>;
