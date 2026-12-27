import { z } from 'zod';

import { missionSettingsSchema } from '#src/tasks/contracts/task-mission.ts';

export const missionStartParamsSchema = z.object({
  id: z.string().min(1).max(200),
});

/** `sandbox` is left out because Mission Control decides it from the stored marks. */
const askedSettingsSchema = missionSettingsSchema.omit({ sandbox: true });

export const missionStartBodySchema = askedSettingsSchema.extend({
  agentId: z.uuid().describe('The agent profile the mission runs as.'),
  benchId: z
    .uuid()
    .optional()
    .describe(
      "The bench to run it on, as its service account id. When left out: the agent's default bench, else the person's.",
    ),
  claudeTokenId: z
    .uuid()
    .optional()
    .describe(
      "A Claude token lent to the agent, to run the mission on. When left out: the agent's own choice.",
    ),
  hostConfirmed: z
    .boolean()
    .optional()
    .describe(
      'The person confirms the mission may run on the Mac itself. Needed when the objective or work under it is marked for the host; it never makes a mission run there.',
    ),
});

export type MissionStartBody = z.infer<typeof missionStartBodySchema>;

export const startedMissionSchema = z.object({
  threadId: z.uuid(),
  taskId: z.uuid(),
});

export type StartedMission = z.infer<typeof startedMissionSchema>;

const conflictSchema = z.object({
  statusCode: z.literal(409),
  code: z.string(),
  error: z.literal('Conflict'),
  message: z.string(),
});

/** The body of a refused start. Only `MISSION_ALREADY_RUNNING` names the mission in the way. */
export const missionStartConflictSchema = z.union([
  conflictSchema.extend({ threadId: z.uuid(), taskId: z.uuid() }),
  conflictSchema,
]);
