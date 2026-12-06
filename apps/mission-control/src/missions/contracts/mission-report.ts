import { missionStatus } from '@good-ground-collective/agentic-communication-standards';
import { z } from 'zod';

const unsupportedSnapshotSchema = z
  .looseObject({
    v: z
      .number()
      .refine((version) => version !== 1, 'Version 1 is read in full.'),
  })
  .describe(
    'A snapshot of a flight-rules JSON version this route does not read.',
  );

/**
 * A `mission.status` envelope whose payload either carries the v1 snapshot the standards define
 * or a snapshot of another version, kept apart so the route can refuse the second with a 422
 * instead of a validation error.
 */
export const missionReportSchema = missionStatus.schema.extend({
  payload: z.union([
    missionStatus.payload,
    missionStatus.payload.extend({ status: unsupportedSnapshotSchema }),
  ]),
});

export type MissionReport = z.output<typeof missionReportSchema>;

export const missionReportResultSchema = z.object({
  outcome: z
    .enum(['stored', 'unchanged'])
    .describe(
      '`stored` when the report is now the latest for its scope, `unchanged` when a report emitted at the same time or later is already kept.',
    ),
});

export type MissionReportResult = z.infer<typeof missionReportResultSchema>;
