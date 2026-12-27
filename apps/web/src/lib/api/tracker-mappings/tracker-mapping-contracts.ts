import { z } from 'zod';
import { workItemStageSchema } from '#lib/api/objectives-contracts.ts';

/** Where a placed value is read from: a GitHub label or Project Status, or a Jira status. */
export const trackerValueSourceSchema = z.enum([
  'label',
  'project_status',
  'status',
]);

export const trackerPrioritySchema = z.enum(['P1', 'P2', 'P3']);

/** A tracker's field as chosen for priority or due date. A GitHub field's id is its name. */
const chosenFieldSchema = z.object({ id: z.string(), name: z.string() });

/** A field the tracker offers to map, and the values of a choice field. */
const mappableFieldSchema = chosenFieldSchema.extend({
  kind: z.enum(['choice', 'date']),
  options: z.array(z.string()),
});

const identityFields = {
  id: z.uuid(),
  provider: z.enum(['github', 'jira']),
  scopeKey: z.string(),
  title: z.string().describe('The organization’s login, or the space’s key.'),
  name: z
    .string()
    .nullable()
    .describe(
      'What Jira calls the space. Null for GitHub, and until it has been read.',
    ),
  site: z
    .string()
    .nullable()
    .describe('The Jira site a space is on. Null for GitHub.'),
};

export const trackerMappingSummarySchema = z.object({
  ...identityFields,
  unmappedCount: z.number().int(),
  github: z
    .object({
      projectCount: z.number().int(),
      repositoryCount: z.number().int(),
    })
    .nullable(),
});

/** `GET /objectives/mappings`. */
export const trackerMappingSummariesSchema = z.object({
  mappings: z.array(trackerMappingSummarySchema),
});

/** `GET /objectives/mappings/:mappingId`, which every change to the mapping answers with too. */
export const trackerMappingSchema = z.object({
  ...identityFields,
  stages: z.array(
    z.object({
      stage: workItemStageSchema,
      source: trackerValueSourceSchema
        .nullable()
        .describe('Null for an empty GitHub row, which reads no source yet.'),
      values: z.array(z.string()),
    }),
  ),
  values: z
    .array(
      z.object({
        source: trackerValueSourceSchema,
        value: z.string(),
        ticketCount: z.number().int(),
      }),
    )
    .describe(
      'The statuses, labels and Project Status options reads have met.',
    ),
  priority: z.object({
    field: chosenFieldSchema.nullable(),
    rows: z.array(
      z.object({
        priority: trackerPrioritySchema,
        values: z.array(z.string()),
      }),
    ),
    values: z
      .array(z.object({ value: z.string(), ticketCount: z.number().int() }))
      .describe('The values of the priority field that reads have met.'),
  }),
  dueDateField: chosenFieldSchema.nullable(),
  fields: z.array(mappableFieldSchema),
  fieldsError: z.string().nullable(),
});

export type WorkItemStage = z.infer<typeof workItemStageSchema>;
export type TrackerValueSource = z.infer<typeof trackerValueSourceSchema>;
export type TrackerMappingSummary = z.infer<typeof trackerMappingSummarySchema>;
export type TrackerMappingSummaries = z.infer<
  typeof trackerMappingSummariesSchema
>;
export type TrackerMapping = z.infer<typeof trackerMappingSchema>;
export type TrackerPriority = z.infer<typeof trackerPrioritySchema>;
export type ChosenField = z.infer<typeof chosenFieldSchema>;
export type MappableField = z.infer<typeof mappableFieldSchema>;

/** One stage row's new values, and on GitHub the source it reads them from. */
export interface TrackerStageChange {
  mappingId: string;
  stage: WorkItemStage;
  values: string[];
  source?: TrackerValueSource | undefined;
}

/** One P row's new values. */
export interface TrackerPriorityChange {
  mappingId: string;
  priority: TrackerPriority;
  values: string[];
}

/** The field priority or due date is read from. Null chooses none. */
export interface TrackerFieldChange {
  mappingId: string;
  field: ChosenField | null;
}
