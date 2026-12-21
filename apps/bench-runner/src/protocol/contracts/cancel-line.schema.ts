import { z } from 'zod';

export const cancelLineSchema = z.object({
  type: z.literal('cancel'),
  reason: z
    .enum(['owner', 'lease_lost', 'shutdown'])
    .describe('Why the daemon asks the runner to stop'),
});

export type CancelLine = z.infer<typeof cancelLineSchema>;
