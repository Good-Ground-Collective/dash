import { z } from 'zod';

export const startMissionSchema = z.object({
  scope: z
    .enum(['epic', 'initiative'])
    .describe('What kind of objective the mission drives'),
  id: z
    .string()
    .min(1)
    .describe('The id `flight-rules mission` takes for that objective'),
});

export type StartMission = z.infer<typeof startMissionSchema>;
