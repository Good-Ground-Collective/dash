import { z } from 'zod';
import { workItemStageSchema } from '#lib/api/objectives-contracts.ts';

export const statusStageSchema = z.object({
  statusName: z.string().min(1),
  defaultStage: workItemStageSchema.describe(
    'The stage Dash’s own rules give the status.',
  ),
  overrideStage: workItemStageSchema
    .nullable()
    .describe(
      'The stage chosen for the workspace instead. Null when none was chosen.',
    ),
});

/** The statuses of one Jira site or one GitHub Project. */
export const statusStageListSchema = z.object({
  connectionId: z.uuid(),
  provider: z.string().min(1),
  scopeNodeId: z
    .string()
    .describe(
      'The GitHub Project’s node id. Empty for a Jira site, whose statuses belong to the whole site.',
    ),
  title: z.string().describe('The Jira site’s address or the Project’s title.'),
  account: z
    .string()
    .describe('The GitHub account that owns the Project, or the Jira account.'),
  statuses: z.array(statusStageSchema),
});

/** `GET /objectives/status-stages`, which changing or resetting a stage answers with too. */
export const statusStagesSchema = z.object({
  lists: z.array(statusStageListSchema),
});

export type WorkItemStage = z.infer<typeof workItemStageSchema>;
export type StatusStage = z.infer<typeof statusStageSchema>;
export type StatusStageList = z.infer<typeof statusStageListSchema>;
export type StatusStages = z.infer<typeof statusStagesSchema>;

/** Which status of which Jira site or GitHub Project a change is about. */
export interface StatusStageTarget {
  connectionId: string;
  scopeNodeId: string;
  statusName: string;
}
