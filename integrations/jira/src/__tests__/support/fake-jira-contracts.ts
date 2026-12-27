import { z } from 'zod';

import { adfNodeSchema } from '#src/contracts/jira-rich-text/jira-rich-text.ts';

export const fakeJiraUserSchema = z.object({
  accountId: z.string(),
  displayName: z.string(),
  avatarUrls: z.object({ '48x48': z.string() }).optional(),
});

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
  projectName: z
    .string()
    .optional()
    .describe('The name of the issue’s project. Left out, none is sent.'),
  implementedBy: z.array(z.string()).optional(),
  description: z
    .union([adfNodeSchema, z.json()])
    .optional()
    .describe('A document, or anything else Jira might send in its place.'),
  customFields: z
    .record(
      z.string(),
      z.union([
        fakeJiraUserSchema,
        z.array(fakeJiraUserSchema),
        z.string(),
        z.object({ value: z.string() }),
      ]),
    )
    .optional()
    .describe(
      'Custom field values by field id: users, a day for a date field or a `value` for a select one. An empty array is an empty people field.',
    ),
  links: z
    .array(
      z.object({
        type: z.string(),
        key: z.string(),
        inward: z.string().default('relates to'),
        outward: z.string().default('relates to'),
        direction: z
          .enum(['inward', 'outward'])
          .default('inward')
          .describe(
            'Which end the linked issue, the one with `key`, is served as. Inward serves it as the `inwardIssue`, so under a Blocks type it blocks the issue showing the link; outward serves it as the `outwardIssue`.',
          ),
      }),
    )
    .optional()
    .describe('Issue links this issue shows, each to the issue with that key.'),
});

/** A synthetic Jira issue, as a test writes it. */
export type FakeJiraIssue = z.input<typeof fakeJiraIssueSchema>;

/** A synthetic Jira issue with its defaults filled in, as the fake serves it. */
export type ServedFakeJiraIssue = z.output<typeof fakeJiraIssueSchema>;

export const fakeJiraReplySchema = z.object({
  status: z.number(),
  headers: z.record(z.string(), z.string()).optional(),
  body: z.string().optional().describe('Sent as is. Defaults to `{}`.'),
});

/** An answer the fake sends instead of its search results. */
export type FakeJiraReply = z.input<typeof fakeJiraReplySchema>;

export const fakeJiraFieldSchema = z.object({
  id: z.string(),
  name: z.string(),
  custom: z.boolean(),
});

export type FakeJiraField = z.input<typeof fakeJiraFieldSchema>;

export const fakeJiraPropsSchema = z.object({
  issues: z.array(fakeJiraIssueSchema),
  fields: z
    .array(fakeJiraFieldSchema)
    .default([])
    .describe('What `GET /rest/api/3/field` lists.'),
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
