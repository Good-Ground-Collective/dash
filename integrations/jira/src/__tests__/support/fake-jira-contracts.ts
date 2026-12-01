import { z } from 'zod';

export const fakeJiraIssueSchema = z.object({
  id: z
    .string()
    .optional()
    .describe('Defaults to a unique id from the issue position.'),
  key: z.string(),
  summary: z.string(),
  issueType: z.enum(['Idea', 'Epic', 'Task']),
  statusCategory: z.enum(['new', 'indeterminate', 'done']).optional(),
  statusName: z
    .string()
    .optional()
    .describe(
      'Defaults to Jira’s stock name for the category: To Do, In Progress or Done.',
    ),
  assignee: z.string().optional(),
  priority: z.string().optional(),
  dueDate: z.string().optional(),
  updated: z.string().optional(),
  parent: z.string().optional().describe('The key of the parent epic.'),
  implementedBy: z.array(z.string()).optional(),
});

/** A synthetic Jira issue, as the fake serves it. */
export type FakeJiraIssue = z.input<typeof fakeJiraIssueSchema>;

export const fakeJiraReplySchema = z.object({
  status: z.number(),
  headers: z.record(z.string(), z.string()).optional(),
  body: z.string().optional().describe('Sent as is. Defaults to `{}`.'),
});

/** An answer the fake sends instead of its search results. */
export type FakeJiraReply = z.input<typeof fakeJiraReplySchema>;

export const fakeJiraPropsSchema = z.object({
  issues: z.array(fakeJiraIssueSchema),
});

export const fakeJiraSearchBodySchema = z.object({
  jql: z.string(),
  fields: z.array(z.string()),
  maxResults: z.number(),
  nextPageToken: z.string().optional(),
});

export type FakeJiraSearchBody = z.infer<typeof fakeJiraSearchBodySchema>;

export interface FakeJiraRequest {
  authorization: string | undefined;
  body: FakeJiraSearchBody;
}

export const fakeJiraAddressSchema = z.object({ port: z.number() });
