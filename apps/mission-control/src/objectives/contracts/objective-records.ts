import {
  objectiveEngineerSchema,
  prioritySchema,
  sandboxMarkSchema,
  statusCategorySchema,
  ticketActivityKindSchema,
  workItemStageSchema,
  workItemStateSchema,
} from '@dash/integrations-core';
import { z } from 'zod';

const nodeIdSchema = z
  .string()
  .min(1)
  .describe('The tracker’s own id, stable across renames and moves.');
const timestampSchema = z.iso.datetime({ offset: true });

const trackedRecordSchema = z.object({
  nodeId: nodeIdSchema,
  title: z.string().min(1),
  url: z.url(),
  state: workItemStateSchema,
  statusName: z
    .string()
    .min(1)
    .describe('The tracker’s own name for the status, as it last read.'),
  stage: workItemStageSchema,
  statusCategory: statusCategorySchema
    .nullable()
    .describe(
      'The category the tracker puts the status in. Null when the tracker has none, or no read has stored it yet.',
    ),
  priority: prioritySchema.nullable(),
  lastActivityAt: timestampSchema,
  scopeKey: z
    .string()
    .nullable()
    .describe(
      'Which tracker mapping the item follows. Null when it follows none, or no read has stored it yet.',
    ),
  statusLabels: z
    .array(z.string())
    .nullable()
    .describe(
      'Every label name the tracker reported, which a mapping picks statuses from. Null until a read stores it.',
    ),
  projectStatus: z
    .string()
    .nullable()
    .describe(
      'The Project’s Status option as the tracker spells it. Null when there is none, or no read has stored it yet.',
    ),
});

export const initiativeRecordSchema = trackedRecordSchema.extend({
  dueDate: z.iso.date().nullable(),
});

export const epicRecordSchema = trackedRecordSchema.extend({
  dueDate: z.iso.date().nullable(),
});

/** An epic inside an initiative. One epic can sit in several. */
export const placementRecordSchema = z.object({
  initiativeNodeId: nodeIdSchema,
  epicNodeId: nodeIdSchema,
});

export const ticketRecordSchema = trackedRecordSchema.extend({
  epicNodeId: nodeIdSchema,
  position: z.int().nonnegative(),
  assignees: z.array(z.string().min(1)),
  dueDate: z.iso.date().nullable(),
  priorityRaw: z
    .string()
    .min(1)
    .nullable()
    .describe(
      'The tracker’s own name for the priority value, which `priority` is mapped from. Null when the tracker reports none.',
    ),
  priorityFieldId: z
    .string()
    .min(1)
    .nullable()
    .describe(
      'The tracker’s field `priorityRaw` was read from. Null when the tracker reports no raw value.',
    ),
  sandbox: sandboxMarkSchema
    .nullable()
    .describe('The mark in the ticket’s body. Null when it has none.'),
});

/** One stored ticket blocked by another stored ticket of the same connection. */
export const dependencyRecordSchema = z.object({
  ticketNodeId: nodeIdSchema,
  blockedByNodeId: nodeIdSchema,
});

export const activityRecordSchema = z.object({
  ticketNodeId: nodeIdSchema,
  kind: ticketActivityKindSchema,
  occurredAt: timestampSchema,
  actor: z.string().min(1).nullable(),
  url: z.url(),
});

/** The sandbox mark of one initiative or epic. */
export const objectiveMarkRecordSchema = z.object({
  nodeId: nodeIdSchema,
  sandbox: sandboxMarkSchema
    .nullable()
    .describe('The mark in the objective’s body. Null when it has none.'),
});

/** The description, engineer and sandbox mark of one initiative or epic, kept apart from the rows every objective read loads. */
export const detailRecordSchema = objectiveMarkRecordSchema.extend({
  level: z.enum(['initiative', 'epic']),
  description: z
    .string()
    .max(20000)
    .nullable()
    .describe('Markdown, or null when the tracker has none.'),
  engineer: objectiveEngineerSchema.nullable(),
});

/** Everything one read of a connection's tracker found, in the shape of its tables. A later read replaces it whole. */
export const objectiveRecordsSchema = z.object({
  initiatives: z.array(initiativeRecordSchema),
  epics: z.array(epicRecordSchema),
  placements: z.array(placementRecordSchema),
  tickets: z.array(ticketRecordSchema),
  dependencies: z.array(dependencyRecordSchema),
  activity: z.array(activityRecordSchema),
  details: z.array(detailRecordSchema),
});

/** An owned connection as the reconcile reads it, through its provider's task tracker. */
export interface ObjectiveSyncTarget {
  connectionId: string;
  workspaceId: string;
  provider: string;
  installationId: string | null;
  account: { login: string; kind: 'organization' | 'user' };
  connectedBy: string | null;
  suspended: boolean;
  lastAttemptedAt: Date | null;
  rateLimitedUntil: Date | null;
}

export type InitiativeRecord = z.infer<typeof initiativeRecordSchema>;
export type EpicRecord = z.infer<typeof epicRecordSchema>;
export type PlacementRecord = z.infer<typeof placementRecordSchema>;
export type TicketRecord = z.infer<typeof ticketRecordSchema>;
export type DetailRecord = z.infer<typeof detailRecordSchema>;
export type ObjectiveMarkRecord = z.infer<typeof objectiveMarkRecordSchema>;
export type DependencyRecord = z.infer<typeof dependencyRecordSchema>;
export type ActivityRecord = z.infer<typeof activityRecordSchema>;
export type ObjectiveRecords = z.infer<typeof objectiveRecordsSchema>;
