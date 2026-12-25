import { z } from 'zod';

/** What `flight-rules mission unhold` prints. */
export const missionUnholdSchema = z.object({
  mission: z
    .enum(['unheld', 'not held'])
    .describe('Whether a held run was released or none was held'),
});
