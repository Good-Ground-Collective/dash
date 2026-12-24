import { z } from 'zod';

/** The part of `flight-rules mission status` output that decides whether a mission goes on. */
export const missionStatusSchema = z.object({
  complete: z.boolean().describe('Whether the objective is done'),
  run: z
    .looseObject({})
    .nullable()
    .optional()
    .describe(
      'The stored mission run, null when none is, absent from a flight-rules that predates it',
    ),
  next: z
    .array(z.unknown())
    .describe('The next action for each ticket; unchanged means no progress'),
});

export type MissionStatus = z.infer<typeof missionStatusSchema>;
