import { z } from 'zod';

import { characterHueSchema } from '#src/auth/definitions/character-hues/character-hues.ts';
import { missionSettingsSchema } from '#src/tasks/contracts/task-mission.ts';
import { taskNetworkSchema } from '#src/tasks/definitions/task-network/task-network.ts';
import { taskStateSchema } from '#src/tasks/definitions/task-states/task-states.ts';

const chatSettingsSchema = missionSettingsSchema.omit({ sandbox: true });

/** The chat running, or that last ran, a mission the workspace started on an objective. */
export const missionChatSchema = chatSettingsSchema.extend({
  threadId: z.uuid().describe('The chat’s thread, which `/tasks/:id` opens.'),
  taskId: z
    .uuid()
    .describe('The task, which the pause, resume and stop routes take.'),
  state: taskStateSchema,
  network: taskNetworkSchema.describe(
    'What the mission may reach: `local` for its bench and the local network as well as the internet.',
  ),
  agentId: z
    .uuid()
    .nullable()
    .describe('The agent running the mission, or null once it was removed.'),
  agentName: z
    .string()
    .nullable()
    .describe('The agent’s name as it is now, or null once it was removed.'),
  agentHue: characterHueSchema.describe(
    'The colour the agent is drawn in, picked from its name, so it changes if the agent is renamed. It is `neutral` when there is no agent or its profile is gone.',
  ),
  benchId: z
    .uuid()
    .nullable()
    .describe('The bench’s service account, or null once it was removed.'),
  benchName: z
    .string()
    .describe('The name the bench had when the mission was started.'),
  claudeTokenId: z
    .uuid()
    .nullable()
    .describe(
      'The Claude token the reader chose for the mission, or null when they chose none or someone else started it. Tokens are personal.',
    ),
  claudeTokenLabel: z
    .string()
    .nullable()
    .describe(
      'What the reader calls the token `claudeTokenId` names, or null when there is none or it was removed.',
    ),
  spendUsd: z
    .number()
    .nonnegative()
    .describe(
      'The cost in US dollars the bench reported when the chat’s run ended. It is 0 until then, including while it is queued, running, waiting or idle, and when it ended with no reported result.',
    ),
  pausedAt: z.iso
    .datetime({ offset: true })
    .nullable()
    .describe('When the mission was paused, or null while it is not.'),
  pauseRequestedAt: z.iso
    .datetime({ offset: true })
    .nullable()
    .describe(
      'When a pause its bench has not heard of yet was asked for, or null.',
    ),
  stopRequestedAt: z.iso
    .datetime({ offset: true })
    .nullable()
    .describe('When a member asked the mission to stop, or null.'),
});

export type MissionChat = z.infer<typeof missionChatSchema>;

export interface MissionChats {
  /**
   * The workspace's unended mission on the objective with tracker node id `objectiveId`, else the
   * one that ended last, else `null`, whoever started it. `claudeTokenId` and `claudeTokenLabel`
   * are null unless `readerUserId` started it.
   */
  forObjective(props: {
    readerUserId: string;
    workspaceId: string;
    objectiveId: string;
  }): Promise<MissionChat | null>;
}
