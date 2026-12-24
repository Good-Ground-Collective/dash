import { z } from 'zod';

/** The part of `flight-rules mission status` output that decides whether a mission goes on. */
export const missionStatusSchema = z.object({
  complete: z.boolean().describe('Whether the objective is done'),
  run: z
    .looseObject({})
    .nullable()
    .describe('The stored mission run, or null when none is'),
  next: z
    .array(z.unknown())
    .describe('The next action for each ticket; unchanged means no progress'),
});

export type MissionStatus = z.infer<typeof missionStatusSchema>;
