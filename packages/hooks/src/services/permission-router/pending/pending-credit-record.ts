import { z } from 'zod';

import { jsonLineSchema } from '#src/contracts/json-line.js';

/** What an ask that went back to the terminal leaves in its credit file. */
export const pendingCreditRecordSchema = jsonLineSchema.pipe(
  z.object({
    agentId: z
      .string()
      .min(1)
      .optional()
      .describe('The subagent the prompt was for; absent for the main agent.'),
  }),
);
