import { z } from 'zod';

/** Sent to every open browser of the connection's workspace once a read has stored a connection's objectives, so they show them without a reload. */
export const objectivesSyncedEventType = 'objectives.synced';

export const objectivesSyncedEventSchema = z.object({
  connectionId: z
    .string()
    .min(1)
    .describe('The connection whose objectives were read'),
});
