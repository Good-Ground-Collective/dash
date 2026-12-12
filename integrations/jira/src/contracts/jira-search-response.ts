import { z } from 'zod';

import { adfNodeSchema } from '#src/contracts/jira-rich-text/jira-rich-text.ts';
import { jiraIssueKeySchema } from '#src/contracts/jira-search-queries.ts';

const jiraIssueIdSchema = z
  .string()
  .regex(/^\d+$/u, 'Expected a numeric Jira issue id')
  .describe('Stable across renames and moves, unlike the key.');

const jiraUserSchema = z.object({
  displayName: z.string().min(1),
  avatarUrls: z
    .object({ '48x48': z.url({ protocol: /^https?$/u }).optional() })
    .partial()
    .optional(),
});

const userFieldValueSchema = z
  .union([jiraUserSchema, z.array(jiraUserSchema)])
  .nullish()
  .describe(
    'A classic user picker sends one user. Jira Product Discovery people fields send an array.',
  );

const customFieldsSchema = z
  .record(z.string(), userFieldValueSchema.catch(null))
  .describe(
    'Custom field keys are dynamic, so every field is read as a user value and the ones that are not users read as empty.',
  );

const linkedIssueSchema = z.object({
  id: jiraIssueIdSchema,
  key: jiraIssueKeySchema,
  fields: z.object({ issuetype: z.object({ name: z.string() }) }),
});

const issueLinkSchema = z.object({
  type: z.object({ name: z.string() }),
  inwardIssue: linkedIssueSchema.optional(),
  outwardIssue: linkedIssueSchema.optional(),
});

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
      description: adfNodeSchema.nullish(),
      issuelinks: z
        .array(issueLinkSchema)
        .nullish()
        .describe('Only sent when asked for, on idea and epic searches.'),
      updated: z.coerce
        .date()
        .transform((moment) => moment.toISOString())
        .describe(
          'Jira writes offsets like +0000, so the moment is rewritten as UTC.',
        ),
    })
    .loose()
    .transform(
      ({ issuetype, duedate, description, issuelinks, ...fields }) => ({
        ...fields,
        issueType: issuetype,
        dueDate: duedate,
        description: description ?? null,
        issueLinks: issuelinks ?? [],
        customFields: customFieldsSchema.parse(fields),
      }),
    ),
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
