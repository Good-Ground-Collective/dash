import { z } from 'zod';

/** The states `ObjectivesStub` can be put in. */
export const scenarioSchema = z.enum([
  'not-connected',
  'first-sync',
  'empty',
  'populated',
  'with-jira',
  'dash-v1',
  'overview',
  'overview-truncated',
  'sync-error',
  'failing',
]);

export const overlayBodySchema = z.strictObject({
  parked: z.boolean().optional(),
  manualProgress: z.number().int().min(0).max(100).nullable().optional(),
  priority: z.enum(['P1', 'P2', 'P3']).nullable().optional(),
  dueDate: z.iso.date().nullable().optional(),
});

export const resolutionBodySchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('delete') }),
  z.object({ action: z.literal('keep') }),
  z.object({ action: z.literal('reparent'), targetNodeId: z.string() }),
]);
