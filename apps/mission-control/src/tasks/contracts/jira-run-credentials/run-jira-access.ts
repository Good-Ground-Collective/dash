import { z } from 'zod';

import { jiraAgentAccessKindSchema } from '#src/jira-agent-access/contracts/jira-agent-access.ts';

/** The Jira access a run's login came from: the site, and whether the app or a service account. */
export const runJiraAccessSchema = z.object({
  site: z.string(),
  kind: jiraAgentAccessKindSchema,
});

export type RunJiraAccess = z.infer<typeof runJiraAccessSchema>;
