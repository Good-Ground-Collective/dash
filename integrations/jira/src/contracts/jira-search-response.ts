import { z } from 'zod';

import { jiraIssueKeySchema } from '#src/contracts/jira-search-queries.ts';

const jiraIssueIdSchema = z
  .string()
  .regex(/^\d+$/u, 'Expected a numeric Jira issue id')
  .describe('Stable across renames and moves, unlike the key.');

export const jiraIssueSchema = z.object({
  id: jiraIssueIdSchema,
  key: jiraIssueKeySchema,
  fields: z
    .object({
      summary: z.string().min(1),
      issuetype: z.object({ name: z.string().min(1) }),
      status: z.object({
        name: z.string().min(1),
        statusCategory: z.object({
          key: z.enum(['new', 'indeterminate', 'done']),
        }),
      }),
      assignee: z
        .object({ displayName: z.string().min(1) })
        .nullable()
        .default(null),
      priority: z
        .object({ name: z.string().min(1) })
        .nullable()
        .default(null),
      parent: z
        .object({ id: jiraIssueIdSchema, key: jiraIssueKeySchema })
        .nullish(),
      duedate: z.iso.date().nullable().default(null),
      updated: z.coerce
        .date()
        .transform((moment) => moment.toISOString())
        .describe(
          'Jira writes offsets like +0000, so the moment is rewritten as UTC.',
        ),
    })
    .transform(({ issuetype, duedate, ...fields }) => ({
      ...fields,
      issueType: issuetype,
      dueDate: duedate,
    })),
});

export const jiraSearchPageSchema = z.object({
  issues: z.array(jiraIssueSchema),
  nextPageToken: z.string().min(1).nullish(),
  isLast: z.boolean().optional(),
});

export const jiraErrorBodySchema = z
  .string()
  .transform((text) => {
    try {
      return JSON.parse(text);
    } catch {
      return null;
    }
  })
  .pipe(
    z
      .object({ errorMessages: z.array(z.string()).default([]) })
      .catch({ errorMessages: [] }),
  )
  .describe('What Jira says is wrong, when it says so in its JSON error body.');

export type JiraIssue = z.infer<typeof jiraIssueSchema>;
export type JiraSearchPage = z.infer<typeof jiraSearchPageSchema>;
