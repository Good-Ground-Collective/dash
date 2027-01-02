import { z } from 'zod';

import { jiraAgentNoLoginReasonSchema } from '#src/jira-agent-access/contracts/jira-agent-access.ts';

/** Why a run on a Jira objective gets no Jira login. */
export const jiraRunNoLoginReasonSchema = z.enum([
  ...jiraAgentNoLoginReasonSchema.options,
  'access-off',
  'objective-not-found',
]);

const jiraRunLoginSchema = z.strictObject({
  token: z.string(),
  expiresAt: z.iso.datetime({ offset: true }),
  cloudId: z.string(),
  site: z.string().describe('The Jira site the objective is on.'),
  project: z
    .string()
    .nullable()
    .describe(
      "The key of the epic's project. For an initiative, the project most of its open epics are in, or of its closed epics when none is open, and `null` with no epic.",
    ),
  discoveryProject: z
    .string()
    .nullable()
    .describe("The key of the initiative idea's project, `null` for an epic."),
  repository: z
    .string()
    .nullable()
    .describe('The repository the task works in, or `null` for none.'),
  requesterAccountId: z
    .string()
    .nullable()
    .describe(
      'The Jira account id of the person who started the task, or `null` when they have no connection of their own to the site.',
    ),
});

export const jiraRunCredentialSchema = z
  .union([
    jiraRunLoginSchema,
    z.strictObject({ reason: jiraRunNoLoginReasonSchema }),
  ])
  .describe(
    "The agents' login on the objective's Jira site with the tracker settings it goes with, or the reason there is none. Only a mission or a preparation chat on a Jira objective has it.",
  );

export type JiraRunCredential = z.infer<typeof jiraRunCredentialSchema>;
