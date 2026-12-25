import { missionStatus } from '@good-ground-collective/agentic-communication-standards';
import { z } from 'zod';
import { taskStateSchema } from '#lib/api/tasks/task-contracts.ts';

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

/**
 * The chat of the mission the person started on the objective: their open one, else the one that
 * ended last. `taskId` takes the pause, resume and stop routes, `threadId` opens the chat.
 */
export const missionChatSchema = z.object({
  threadId: z.string(),
  taskId: z.string(),
  state: taskStateSchema,
  agentId: z.string().nullable(),
  agentName: z.string().nullable(),
  benchId: z.string().nullable(),
  benchName: z.string(),
  claudeTokenId: z.string().nullable(),
  trustedLogins: z.array(z.string()),
  baseBranch: z.string(),
  ticketsInFlight: z.number().int(),
  pausedAt: z.coerce.date().nullable(),
  pauseRequestedAt: z.coerce.date().nullable(),
  stopRequestedAt: z.coerce.date().nullable(),
});

/** `GET /objectives/:id/mission`. */
export const objectiveMissionResponseSchema = z.object({
  mission: objectiveMissionReportSchema.nullable(),
  missionChat: missionChatSchema.nullable().default(null),
});

export type MissionChat = z.infer<typeof missionChatSchema>;

export type ObjectiveMissionRead = z.infer<
  typeof objectiveMissionResponseSchema
>;

export type ObjectiveMissionReport = z.infer<
  typeof objectiveMissionReportSchema
>;

export type MissionStopRequested = z.infer<typeof missionStopRequestedSchema>;

export type MissionStatusReport = ObjectiveMissionReport['status'];

export type MissionItem = MissionStatusReport['done'][number];
