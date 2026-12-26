import { z } from 'zod';

/** The 202 body of `POST /objectives/:id/sync`: the read was accepted, not finished. */
export const objectiveSyncStartedSchema = z.object({
  connectionId: z.string().min(1),
  startedAt: z.coerce.date(),
});

/** The 429 body of a Sync now that follows another of the same connection too closely. */
export const objectiveSyncCooldownSchema = z.object({
  code: z.literal('OBJECTIVE_SYNC_COOLDOWN'),
  retryAfterSeconds: z.number().int().positive(),
});

export type ObjectiveSyncStarted = z.infer<typeof objectiveSyncStartedSchema>;
