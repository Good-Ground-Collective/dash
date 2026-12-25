import { z } from 'zod';

import { jiraIssueKeySchema } from '#src/contracts/jira-search-queries.ts';

export const jiraIssueIdSchema = z
  .string()
  .regex(/^\d+$/u, 'Expected a numeric Jira issue id')
  .describe('Stable across renames and moves, unlike the key.');

export const jiraUserSchema = z
  .object({
    displayName: z.string().min(1),
    avatarUrls: z
      .object({
        '48x48': z
          .url({ protocol: /^https?$/u })
          .optional()
          .catch(undefined)
          .describe('A bad avatar address leaves the user without an avatar.'),
      })
      .optional(),
  })
  .transform(({ displayName, avatarUrls }) => ({
    displayName,
    avatarUrl: avatarUrls?.['48x48'] ?? null,
  }));

const userFieldValueSchema = z
  .union([jiraUserSchema, z.array(jiraUserSchema)])
  .nullish()
  .describe(
    'A classic user picker sends one user. Jira Product Discovery people fields send an array.',
  );

export const jiraUserFieldsSchema = z
  .record(z.string(), userFieldValueSchema.catch(null))
  .describe(
    'Custom field keys are dynamic, so every field is read as a user value and the ones that are not users read as empty.',
  );

const linkedIssueSchema = z
  .object({
    id: jiraIssueIdSchema,
    key: jiraIssueKeySchema,
    fields: z.object({ issuetype: z.object({ name: z.string() }) }),
  })
  .transform(({ id, key, fields }) => ({
    id,
    key,
    fields: { issueType: fields.issuetype },
  }));

export const jiraIssueLinkSchema = z.object({
  type: z.object({
    name: z.string(),
    inward: z.string(),
    outward: z.string(),
  }),
  inwardIssue: linkedIssueSchema.optional(),
  outwardIssue: linkedIssueSchema.optional(),
});
