import { prioritySchema } from '@dash/integrations-core';
import { z } from 'zod';

import { overlaySchema } from '#src/objectives/contracts/objectives.ts';

const nodeIdSchema = z.string().min(1).max(200);

export const orphanParamsSchema = z.object({ nodeId: nodeIdSchema });

export const droppedFieldSchema = z
  .enum(['priority', 'dueDate', 'manualProgress'])
  .describe('A field the target’s tracker sets, so Dash didn’t carry it over.');

export const orphanedObjectiveSchema = z.object({
  id: nodeIdSchema.describe('The tracker’s id of the objective that is gone.'),
  kind: z
    .enum(['initiative', 'epic'])
    .nullable()
    .describe(
      'Null when Dash only noticed the orphan after the node was gone.',
    ),
  title: z.string().nullable(),
  url: z.url().nullable(),
  orphanedAt: z.iso.datetime({ offset: true }),
  kept: z
    .boolean()
    .describe(
      'True once the person chose to leave it, so it is never removed.',
    ),
  overlay: z.object({
    parked: z.boolean(),
    manualProgress: z.int().min(0).max(100).nullable(),
    priority: prioritySchema.nullable(),
    dueDate: z.iso.date().nullable(),
  }),
});

/** `GET /objectives/orphans`: the signed-in person's overlays whose objective left their trackers. */
export const orphanedObjectivesSchema = z.object({
  orphans: z.array(orphanedObjectiveSchema),
});

export const orphanResolutionSchema = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('delete') }),
  z.strictObject({ action: z.literal('keep') }),
  z.strictObject({
    action: z.literal('reparent'),
    targetNodeId: nodeIdSchema.describe(
      'An initiative or epic of the person’s that has no overlay of its own.',
    ),
  }),
]);

export const orphanResolvedSchema = z.object({
  overlay: overlaySchema
    .nullable()
    .describe('The overlay now on the target after a move, null otherwise.'),
  droppedFields: z.array(droppedFieldSchema),
});

export type OrphanedObjective = z.infer<typeof orphanedObjectiveSchema>;
export type OrphanResolution = z.infer<typeof orphanResolutionSchema>;
export type OrphanResolved = z.infer<typeof orphanResolvedSchema>;
export type DroppedField = z.infer<typeof droppedFieldSchema>;
