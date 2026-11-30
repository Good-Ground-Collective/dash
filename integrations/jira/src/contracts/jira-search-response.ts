import { z } from 'zod';

export const jiraIssueSchema = z.object({
  key: z.string().min(1),
  fields: z.object({
    summary: z.string().min(1),
    issuetype: z.object({ name: z.string().min(1) }),
    status: z.object({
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
    parent: z.object({ key: z.string().min(1) }).nullish(),
    duedate: z.iso.date().nullable().default(null),
    updated: z.coerce
      .date()
      .transform((moment) => moment.toISOString())
      .describe(
        'Jira writes offsets like +0000, so the moment is rewritten as UTC.',
      ),
  }),
});

export const jiraSearchPageSchema = z.object({
  issues: z.array(jiraIssueSchema),
  nextPageToken: z.string().min(1).nullish(),
  isLast: z.boolean().optional(),
});

export type JiraIssue = z.infer<typeof jiraIssueSchema>;
export type JiraSearchPage = z.infer<typeof jiraSearchPageSchema>;
