import {
  followableWorkSchema,
  maxFollowableWorkMatches,
} from '@dash/integrations-core';
import { z } from 'zod';

const issueKeySchema = z
  .string()
  .regex(/^[A-Z][A-Z\d_]*-\d+$/u, 'Expected a Jira issue key')
  .max(60);

export const jiraFollowSiteParamsSchema = z.object({
  id: z.uuid().describe('The Jira site connection.'),
});

export const jiraFollowParamsSchema = jiraFollowSiteParamsSchema.extend({
  key: issueKeySchema.describe('The idea or epic.'),
});

export const jiraFollowSearchQuerySchema = z.object({
  q: z
    .string()
    .trim()
    .min(2, 'Type at least two characters to search.')
    .max(100)
    .describe('A key, or words of the summary.'),
});

export const jiraFollowBodySchema = followableWorkSchema.extend({
  key: issueKeySchema,
  summary: z.string().trim().min(1).max(500),
});

/** What a person follows on one site. Following and unfollowing answer it whole, so the page can show it without reading again. */
export const jiraFollowsSchema = z.object({
  follows: z.array(followableWorkSchema),
});

export const jiraFollowMatchesSchema = z.object({
  matches: z
    .array(followableWorkSchema)
    .max(maxFollowableWorkMatches)
    .describe('Ideas and epics of the site, followed or not.'),
});

export type JiraFollowList = z.infer<typeof jiraFollowsSchema>;
export type JiraFollowMatches = z.infer<typeof jiraFollowMatchesSchema>;
