import { z } from 'zod';

import {
  baseBranchSchema,
  missionSettingsSchema,
} from '#src/tasks/contracts/task-mission.ts';
import { taskNetworkSchema } from '#src/tasks/definitions/task-network/task-network.ts';
import { pickedRepositorySchema } from '#src/tasks/missions/contracts/picked-repository.ts';

export const missionStartParamsSchema = z.object({
  id: z.string().min(1).max(200),
});

/** `sandbox` is left out because Mission Control decides it from the stored marks. */
const askedSettingsSchema = missionSettingsSchema.omit({ sandbox: true });

export const missionStartBodySchema = askedSettingsSchema.extend({
  baseBranch: baseBranchSchema
    .optional()
    .describe(
      "The branch the mission branches from and merges into. When left out: the default branch of the mission's repository.",
    ),
  repository: pickedRepositorySchema
    .optional()
    .describe(
      'The repository to work in, as `owner/name`. Ignored when the objective has one of its own. Needed when it has none, except for a GitHub objective, which then starts in no repository.',
    ),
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
  network: taskNetworkSchema
    .optional()
    .describe(
      'What the mission may reach: `local` opens its bench and the local network. When left out: `internet`, the internet alone. A mission on the host is not cut off and is stored as `internet`.',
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
