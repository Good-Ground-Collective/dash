import { missionStatus } from '@good-ground-collective/agentic-communication-standards';
import { z } from 'zod';

/** The latest stop asked for over a mission's session: `deliveredAt` is null until a forwarder has written it to the session's inbox, and `expiredAt` is set once Mission Control stopped offering it. */
export const missionStopSchema = z.object({
  requestedAt: z.coerce.date(),
  deliveredAt: z.coerce.date().nullable(),
  expiredAt: z.coerce.date().nullable(),
});

/** `POST /objectives/:id/mission/stop`: the pending stop, new or already waiting. */
export const missionStopRequestedSchema = z.object({
  stop: z.object({ id: z.string(), requestedAt: z.coerce.date() }),
});

/** The latest mission snapshot Mission Control holds over an objective. */
export const objectiveMissionReportSchema = missionStatus.payload
  .pick({ sessionId: true, harness: true, status: true })
  .extend({
    repository: z.string().nullable(),
    reportedAt: z.coerce.date(),
    receivedAt: z.coerce.date(),
    stop: missionStopSchema.nullable(),
  });

/** `GET /objectives/:id/mission`. */
export const objectiveMissionResponseSchema = z.object({
  mission: objectiveMissionReportSchema.nullable(),
});

export type ObjectiveMissionReport = z.infer<
  typeof objectiveMissionReportSchema
>;

export type MissionStopRequested = z.infer<typeof missionStopRequestedSchema>;

export type MissionStatusReport = ObjectiveMissionReport['status'];

export type MissionItem = MissionStatusReport['done'][number];
