import { z } from 'zod';

import { agentIdentifierSchema } from '#src/auth/contracts/service-account.ts';
import { jiraRunCredentialSchema } from '#src/tasks/contracts/jira-run-credentials/jira-run-credential.ts';
import { taskStateSchema } from '#src/tasks/definitions/task-states/task-states.ts';

export const benchTasksParamsSchema = z.object({
  benchId: agentIdentifierSchema.describe(
    "The bench id the bench was paired with, or its service account id. A key may use only its own bench's tasks.",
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
  credentialsRevoked: z
    .boolean()
    .describe(
      'True once a credential the run draws on was taken away, so the bench stops it. The lease is no longer extended.',
    ),
});

const claudeRunCredentialSchema = z
  .object({ tokenId: z.uuid(), token: z.string() })
  .describe('The Claude token chosen when the task was claimed.');

const restrictedRunSchema = z
  .boolean()
  .describe(
    "`true` when the person who started the task is not the one who paired the bench, so the run must not use what is the pairer's own.",
  );

const agentRunCredentialsSchema = z.object({
  work: z.literal('agent').describe('The task runs as an agent.'),
  restricted: restrictedRunSchema,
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
  claude: claudeRunCredentialSchema,
  name: z.string().describe("The agent's name."),
  persona: z
    .string()
    .nullable()
    .describe("The agent's persona, or `null` while it is turned off."),
  plugins: z.array(z.string()),
  jira: jiraRunCredentialSchema.optional(),
});

const personalRunCredentialsSchema = z.object({
  work: z
    .literal('personal')
    .describe('The task has no agent and runs as the person who started it.'),
  restricted: restrictedRunSchema,
  claude: claudeRunCredentialSchema,
  github: z
    .object({
      token: z.string(),
      expiresAt: z.iso.datetime({ offset: true }),
      login: z.string().describe('The GitHub login the token acts as.'),
    })
    .nullable()
    .describe(
      'The GitHub user token of the person who started the task, or `null` when they have linked no account, must authorize again, or GitHub is not configured.',
    ),
  jira: jiraRunCredentialSchema.optional(),
});

export const benchTaskRunCredentialsSchema = z.discriminatedUnion('work', [
  agentRunCredentialsSchema,
  personalRunCredentialsSchema,
]);

export type BenchTaskRunCredentials = z.infer<
  typeof benchTaskRunCredentialsSchema
>;
