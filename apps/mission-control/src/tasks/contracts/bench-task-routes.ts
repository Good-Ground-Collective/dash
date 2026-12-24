import { z } from 'zod';

import { taskStateSchema } from '#src/tasks/definitions/task-states/task-states.ts';

export const benchTasksParamsSchema = z.object({
  benchId: z
    .uuid()
    .describe(
      "The bench's service account id. A key may use only its own bench's tasks.",
    ),
});

export const benchTaskParamsSchema = benchTasksParamsSchema.extend({
  taskId: z.uuid().describe('The task, as listed in the offers.'),
});

export const benchTaskOffersSchema = z.object({
  capacity: z
    .int()
    .describe(
      "The bench's slots. The tasks it holds, each counted by its weight, fill them.",
    ),
  offers: z.array(z.object({ taskId: z.uuid(), queuedAt: z.iso.datetime() })),
  held: z.array(z.object({ taskId: z.uuid(), claimId: z.uuid() })),
  chats: z
    .array(z.object({ taskId: z.uuid(), state: taskStateSchema }))
    .describe(
      "Every chat of the bench that has not ended, held or not. A bench that keeps a resumable chat's folder releases it once the chat is no longer listed: the owner closed or cancelled it.",
    ),
});

export const benchTaskLeaseBodySchema = z.object({
  claimId: z.uuid().describe('The claim the bench was given for the task.'),
});

export const benchTaskLeaseSchema = z.object({
  leaseExpiresAt: z.iso.datetime(),
  cancelRequested: z
    .boolean()
    .describe('True once the owner asked to cancel, so the bench stops it.'),
});

export const benchTaskRunCredentialsSchema = z.object({
  github: z
    .object({
      token: z.string(),
      expiresAt: z.iso.datetime({ offset: true }),
      slug: z.string(),
      botLogin: z.string(),
    })
    .nullable()
    .describe(
      "The installation token of the agent's GitHub App, or `null` for an agent with no GitHub identity.",
    ),
  claude: z
    .object({ tokenId: z.uuid(), token: z.string() })
    .describe('The Claude token chosen when the task was claimed.'),
  name: z.string().describe("The agent's name."),
  persona: z
    .string()
    .nullable()
    .describe("The agent's persona, or `null` while it is turned off."),
  plugins: z.array(z.string()),
});
