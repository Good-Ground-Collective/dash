import {
  mappableFieldSchema,
  prioritySchema,
  workItemStageSchema,
} from '@dash/integrations-core';
import { z } from 'zod';

import { mappedFieldSchema } from '#src/objectives/contracts/field-mapping.ts';
import {
  trackerMappingProviders,
  trackerValueSources,
} from '#src/objectives/contracts/tracker-mappings/tracker-mappings.ts';

const valueSchema = z
  .string()
  .min(1)
  .max(255)
  .describe('The tracker’s own name for a status, label or priority value.');

const valuesSchema = z
  .array(valueSchema)
  .max(200)
  .describe('Every value the row holds afterwards. Empty to clear it.');

const identityFields = {
  id: z.uuid(),
  provider: z.enum(trackerMappingProviders),
  scopeKey: z.string(),
  title: z.string().describe('The organization’s login, or the space’s key.'),
  name: z
    .string()
    .nullable()
    .describe(
      'What Jira calls the space. Null for GitHub, and until a read of the space has met it.',
    ),
  site: z
    .string()
    .nullable()
    .describe('The Jira site a space is on. Null for GitHub.'),
};

export const trackerMappingSummarySchema = z.object({
  ...identityFields,
  unmappedCount: z
    .number()
    .int()
    .describe('Seen statuses, labels and Project Status options in no row.'),
  github: z
    .object({
      projectCount: z.number().int(),
      repositoryCount: z.number().int(),
    })
    .nullable()
    .describe(
      'The organization’s followed Projects and the repositories the workspace’s connections cover in it. Null for Jira.',
    ),
});

export const trackerMappingSummariesSchema = z.object({
  mappings: z.array(trackerMappingSummarySchema),
});

const seenValueSchema = z.object({
  value: valueSchema,
  ticketCount: z.number().int(),
  placed: z.boolean().describe('Whether a row holds the value.'),
});

export const trackerMappingSchema = z.object({
  ...identityFields,
  stages: z
    .array(
      z.object({
        stage: workItemStageSchema,
        source: z
          .enum(trackerValueSources)
          .nullable()
          .describe('Null for an empty GitHub row, which reads no source yet.'),
        values: z.array(z.string()),
      }),
    )
    .describe('One row for each Dash stage, furthest along last.'),
  values: z
    .array(seenValueSchema.extend({ source: z.enum(trackerValueSources) }))
    .describe(
      'The statuses, labels and Project Status options reads have met.',
    ),
  priority: z.object({
    field: mappedFieldSchema.nullable(),
    rows: z.array(
      z.object({ priority: prioritySchema, values: z.array(z.string()) }),
    ),
    values: z.array(seenValueSchema),
  }),
  dueDateField: mappedFieldSchema.nullable(),
  fields: z
    .array(mappableFieldSchema)
    .describe('What priority and due date can be mapped to in the scope.'),
  fieldsError: z
    .string()
    .nullable()
    .describe(
      'Why the tracker’s fields could not be listed, if they could not.',
    ),
});

export const trackerMappingParamsSchema = z.object({ mappingId: z.uuid() });

export const trackerStageParamsSchema = trackerMappingParamsSchema.extend({
  stage: workItemStageSchema,
});

export const trackerPriorityParamsSchema = trackerMappingParamsSchema.extend({
  priority: prioritySchema,
});

export const trackerStageBodySchema = z.object({
  values: valuesSchema,
  source: z
    .enum(['label', 'project_status'])
    .optional()
    .describe(
      'Where a GitHub row reads its values. Required for a GitHub row with values, and refused for Jira.',
    ),
});

export const trackerPriorityValuesBodySchema = z.object({
  values: valuesSchema,
});

export const trackerFieldBodySchema = z.object({
  field: mappedFieldSchema.nullable().describe('Null to choose none.'),
});

export type TrackerMappingSummaryView = z.infer<
  typeof trackerMappingSummarySchema
>;
export type TrackerMappingView = z.infer<typeof trackerMappingSchema>;
export type TrackerStageBody = z.infer<typeof trackerStageBodySchema>;
