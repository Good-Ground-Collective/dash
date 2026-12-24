import { z } from 'zod';

export const startMissionSchema = z.object({
  scope: z
    .enum(['epic', 'initiative'])
    .describe('What kind of objective the mission drives'),
  id: z
    .string()
    .max(200)
    .regex(/^[A-Za-z0-9][A-Za-z0-9._-]*(?:\/[A-Za-z0-9._-]+#\d+)?$/)
    .describe(
      'The id `flight-rules mission` takes for that objective: an issue number, a Jira key or `owner/repo#n`',
    ),
});

export type StartMission = z.infer<typeof startMissionSchema>;
