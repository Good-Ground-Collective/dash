import { z } from 'zod';

/** `POST /objectives/:id/sync`. */
export const objectiveSyncStartedSchema = z.object({
  connectionId: z
    .uuid()
    .describe('The connection being read, which the finish event names'),
  startedAt: z.iso
    .datetime({ offset: true })
    .describe('When Sync now was accepted'),
});

/** The refusal of a Sync now that follows another of the same connection too closely. */
export const objectiveSyncCooldownSchema = z.object({
  statusCode: z.literal(429),
  code: z.literal('OBJECTIVE_SYNC_COOLDOWN'),
  error: z.string(),
  message: z.string(),
  retryAfterSeconds: z.int().positive(),
});

export type ObjectiveSyncStarted = z.infer<typeof objectiveSyncStartedSchema>;
