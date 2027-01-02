import { z } from 'zod';

import { taskNetworkSchema } from '#src/tasks/definitions/task-network/task-network.ts';
import { startedMissionSchema } from '#src/tasks/missions/contracts/mission-start-routes.ts';

export const preparationStartBodySchema = z.object({
  agentId: z.uuid().describe('The agent profile the chat runs as.'),
  benchId: z
    .uuid()
    .optional()
    .describe(
      "The bench to run it on, as its service account id. When left out: the agent's default bench, else the person's.",
    ),
  network: taskNetworkSchema
    .optional()
    .describe(
      'What the chat may reach: `local` opens its bench and the local network. When left out: `internet`, the internet alone.',
    ),
  repository: z
    .string()
    .min(1)
    .max(200)
    .optional()
    .describe(
      'The repository to work in, as `owner/name`. Needed when the objective has none of its own, and ignored when it has one.',
    ),
});

export type PreparationStartBody = z.infer<typeof preparationStartBodySchema>;

/** The chat's thread and task, named as a started mission's are. */
export const preparationChatSchema = startedMissionSchema;
