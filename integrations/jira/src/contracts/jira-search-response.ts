import { z } from 'zod';

import {
  jiraIssueIdSchema,
  jiraIssueLinkSchema,
  jiraUserFieldsSchema,
} from '#src/contracts/jira-issue-fields.ts';
import { jiraDescriptionSchema } from '#src/contracts/jira-rich-text/jira-description.ts';
import { jiraIssueKeySchema } from '#src/contracts/jira-search-queries.ts';

const jiraCustomFieldsSchema = z
  .record(z.string(), z.json())
  .transform((fields) =>
    Object.fromEntries(
      Object.entries(fields).filter(([key]) => key.startsWith('customfield_')),
    ),
  )
  .describe('Every custom field an issue was sent with, as Jira sent it.');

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
      project: z.object({ name: z.string().min(1) }).nullish(),
      description: jiraDescriptionSchema.optional(),
      issuelinks: z
        .array(jiraIssueLinkSchema)
        .nullish()
        .describe(
          'Only sent when asked for. Every search Dash builds objectives from asks.',
        ),
      updated: z.coerce
        .date()
        .transform((moment) => moment.toISOString())
        .describe(
          'Jira writes offsets like +0000, so the moment is rewritten as UTC.',
        ),
    })
    .loose()
    .transform(
      ({
        summary,
        issuetype,
        status,
        assignee,
        priority,
        parent,
        duedate,
        project,
        description,
        issuelinks,
        updated,
        ...unread
      }) => ({
        summary,
        issueType: issuetype,
        status,
        assignee,
        priority,
        parent,
        dueDate: duedate,
        projectName: project?.name ?? null,
        description: description?.document ?? null,
        sandbox: description?.sandbox ?? null,
        issueLinks: issuelinks ?? [],
        updated,
        customFields: jiraCustomFieldsSchema.parse(unread),
      }),
    )
    .transform((fields) => ({
      ...fields,
      userFields: jiraUserFieldsSchema.parse(fields.customFields),
    })),
});

export const jiraSearchPageSchema = z.object({
  issues: z.array(jiraIssueSchema),
  nextPageToken: z.string().min(1).nullish(),
  isLast: z.boolean().optional(),
});

/** A page whose issues are read for their marks alone, so their descriptions go no further. */
export const jiraMarkPageSchema = jiraSearchPageSchema.transform((page) => ({
  ...page,
  issues: page.issues.map((issue) => ({
    ...issue,
    fields: { ...issue.fields, description: null },
  })),
}));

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
