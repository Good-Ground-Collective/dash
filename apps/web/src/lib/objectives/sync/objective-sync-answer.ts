import { z } from 'zod';

/** The `?/syncNow` action's answer: no message when the read was accepted. */
export const objectiveSyncAnswerSchema = z.object({
  message: z.string().nullable(),
  retryAfterSeconds: z.number().nullable(),
});

export type ObjectiveSyncAnswer = z.infer<typeof objectiveSyncAnswerSchema>;
