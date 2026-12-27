import { z } from 'zod';
import { workItemStageSchema } from '#lib/api/objectives-contracts.ts';

/** Where a placed value is read from: a GitHub label or Project Status, or a Jira status. */
export const trackerValueSourceSchema = z.enum([
  'label',
  'project_status',
  'status',
]);

const identityFields = {
  id: z.uuid(),
  provider: z.enum(['github', 'jira']),
  scopeKey: z.string(),
  title: z.string().describe('The organization’s login, or the space’s key.'),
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

/** `GET /objectives/mappings/:mappingId`, which changing a stage row answers with too. */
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
});

export type WorkItemStage = z.infer<typeof workItemStageSchema>;
export type TrackerValueSource = z.infer<typeof trackerValueSourceSchema>;
export type TrackerMappingSummary = z.infer<typeof trackerMappingSummarySchema>;
export type TrackerMappingSummaries = z.infer<
  typeof trackerMappingSummariesSchema
>;
export type TrackerMapping = z.infer<typeof trackerMappingSchema>;

/** One stage row's new values, and on GitHub the source it reads them from. */
export interface TrackerStageChange {
  mappingId: string;
  stage: WorkItemStage;
  values: string[];
  source?: TrackerValueSource | undefined;
}
