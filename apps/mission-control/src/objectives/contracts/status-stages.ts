import { providerIdSchema, workItemStageSchema } from '@dash/integrations-core';
import { z } from 'zod';

const scopeNodeIdSchema = z
  .string()
  .max(200)
  .describe(
    'The GitHub Project’s node id. Empty for a Jira site, whose statuses belong to the whole site.',
  );

const statusNameSchema = z
  .string()
  .min(1)
  .max(255)
  .describe('The tracker’s own name for the status, such as “In Review”.');

/** One status a tracker has reported, with where Dash puts it by default and where a member of the workspace put it instead. */
export const statusStageSchema = z.object({
  statusName: statusNameSchema,
  defaultStage: workItemStageSchema.describe(
    'The stage Dash’s own rules give the status.',
  ),
  overrideStage: workItemStageSchema
    .nullable()
    .describe(
      'The stage a member of the workspace chose instead. Null when none was chosen.',
    ),
});

/** The statuses of one Jira site or one GitHub Project. */
export const statusStageListSchema = z.object({
  connectionId: z.uuid(),
  provider: providerIdSchema,
  scopeNodeId: scopeNodeIdSchema,
  title: z.string().describe('The Jira site’s address or the Project’s title.'),
  account: z
    .string()
    .describe('The GitHub account that owns the Project, or the Jira account.'),
  statuses: z.array(statusStageSchema),
});

export const statusStagesSchema = z.object({
  lists: z.array(statusStageListSchema),
});

const statusStageTargetFields = {
  connectionId: z.uuid(),
  scopeNodeId: scopeNodeIdSchema,
  statusName: statusNameSchema,
};

export const statusStageChangeBodySchema = z.object({
  ...statusStageTargetFields,
  stage: workItemStageSchema,
});

export const statusStageResetQuerySchema = z.object(statusStageTargetFields);

export type StatusStage = z.infer<typeof statusStageSchema>;
export type StatusStageList = z.infer<typeof statusStageListSchema>;
export type StatusStageLists = z.infer<typeof statusStagesSchema>;
export type StatusStageTarget = z.infer<typeof statusStageResetQuerySchema>;

/** A status a read found, with the stage Dash's default rules gave it. */
export interface SeenStatus {
  scopeNodeId: string;
  statusName: string;
  defaultStage: StatusStage['defaultStage'];
}

/** The stage a member of the workspace chose for one status of a Jira site or GitHub Project. */
export interface StatusStageOverride {
  scopeNodeId: string;
  statusName: string;
  stage: StatusStage['defaultStage'];
}
