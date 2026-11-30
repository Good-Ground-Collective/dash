import { z } from 'zod';

/** An idea or epic on a Jira site, which a person may follow. */
export const jiraWorkSchema = z.object({
  key: z.string().min(1),
  summary: z.string(),
  kind: z
    .enum(['idea', 'epic'])
    .describe(
      'An idea is planned in a discovery project and implemented by epics; an epic holds the tickets.',
    ),
});

/** What a person follows on one site, which following and unfollowing answer with too. */
export const jiraFollowListSchema = z.object({
  follows: z.array(jiraWorkSchema),
});

export const jiraFollowMatchesSchema = z.object({
  matches: z
    .array(jiraWorkSchema)
    .describe('Ideas and epics of the site, followed or not; at most 50.'),
});

export type JiraWork = z.infer<typeof jiraWorkSchema>;
export type JiraFollowList = z.infer<typeof jiraFollowListSchema>;
export type JiraFollowMatches = z.infer<typeof jiraFollowMatchesSchema>;
