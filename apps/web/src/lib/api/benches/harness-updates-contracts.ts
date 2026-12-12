import { z } from 'zod';

export const benchCommandStatusSchema = z.enum([
  'pending',
  'running',
  'succeeded',
  'failed',
  'deferred',
]);

export const benchCommandRecordSchema = z.object({
  commandId: z.string(),
  harnessId: z.string(),
  status: benchCommandStatusSchema,
  requestedAt: z.iso.datetime({ offset: true }),
  completedAt: z.iso.datetime({ offset: true }).nullable(),
  exitStatus: z.int().nullable(),
  outputTail: z
    .string()
    .nullable()
    .describe(
      'Untrusted text from the bench: show it as text and never as markup.',
    ),
  versionAfter: z.string().nullable(),
});

export const benchHarnessMatrixSchema = z.object({
  benchId: z.string(),
  canUpdate: z
    .boolean()
    .describe(
      'Whether the bench was paired with the harness update permission. Without it the page offers no Update button.',
    ),
  harnesses: z.array(
    z.object({
      id: z.string(),
      installedVersion: z.string(),
      latestVersion: z.string().nullable(),
      behind: z.boolean().nullable(),
      updatable: z.boolean(),
      latestCommand: benchCommandRecordSchema.nullable(),
    }),
  ),
  actions: z
    .array(
      z.object({
        id: z.string(),
        latestCommand: benchCommandRecordSchema.nullable(),
      }),
    )
    .default([])
    .describe(
      'The update actions that are not a harness, `bench-daemon` and `claude-plugins`, each with the run last asked for, or `null` for none.',
    ),
});

export type BenchCommandStatus = z.infer<typeof benchCommandStatusSchema>;
export type BenchCommandRecord = z.infer<typeof benchCommandRecordSchema>;
export type BenchHarnessMatrix = z.infer<typeof benchHarnessMatrixSchema>;
