import { missionStatus } from '@good-ground-collective/agentic-communication-standards';
import { z } from 'zod';

/** The latest mission snapshot Mission Control holds over an objective. */
export const objectiveMissionReportSchema = missionStatus.payload
  .pick({ sessionId: true, harness: true, status: true })
  .extend({
    repository: z.string().nullable(),
    reportedAt: z.coerce.date(),
  });

/** `GET /objectives/:id/mission`. */
export const objectiveMissionResponseSchema = z.object({
  mission: objectiveMissionReportSchema.nullable(),
});

export type ObjectiveMissionReport = z.infer<
  typeof objectiveMissionReportSchema
>;

export type MissionStatusReport = ObjectiveMissionReport['status'];

export type MissionItem = MissionStatusReport['done'][number];
