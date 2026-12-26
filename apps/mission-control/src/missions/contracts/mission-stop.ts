import { agentStop } from '@good-ground-collective/agentic-communication-standards';
import { z } from 'zod';

/** The most stops one fetch hands a forwarder, and the most one acknowledgement names. */
export const missionStopClaimLimit = 100;

/**
 * How long a stop may wait for its forwarder before it expires. A forwarder polls every few
 * seconds, so a stop still waiting after this long is addressed to a session with no mailbox
 * on that machine, or a machine that stayed offline well past when a stop was useful.
 *
 * Mission Control doesn't send the moment a stop expires, so the clients repeat this number in
 * `apps/web/src/lib/objectives/mission/mission-stop.ts` and
 * `apps/ios/Dash/Objectives/Models/Mission/MissionStopRequest.swift`.
 */
export const missionStopExpiryMilliseconds = 6 * 60 * 60 * 1000;

/** `POST /objectives/:id/mission/stop`. */
export const missionStopRequestResponseSchema = z.object({
  stop: z
    .object({
      id: z
        .uuid()
        .describe(
          'The `agent.stop` envelope id, or the mission task’s id when the objective’s mission task was stopped.',
        ),
      requestedAt: z.iso
        .datetime({ offset: true })
        .describe('When the stop was asked for.'),
    })
    .describe(
      'The stop asked for: of the objective’s mission task, or else the pending request for the mission’s session.',
    ),
});

/** The stop asked of an objective's mission task. */
export interface StoppedMissionTask {
  taskId: string;
  requestedAt: Date;
}

export interface MissionTaskStops {
  /**
   * Stops the person's own unended mission task on the objective, in whichever workspace it is, or
   * answers `null` when there is none.
   */
  stopForObjective(props: {
    userId: string;
    objectiveId: string;
  }): Promise<StoppedMissionTask | null>;
  /**
   * Stops the workspace's unended mission task on the objective, whoever started it, or answers
   * `null` when there is none. Only for a workspace already checked to hold the objective.
   */
  stopInWorkspace(props: {
    workspaceId: string;
    objectiveId: string;
  }): Promise<StoppedMissionTask | null>;
}

/** Where the latest stop asked for over a mission's session stands. */
export const objectiveMissionStopSchema = z.object({
  requestedAt: z.iso
    .datetime({ offset: true })
    .describe('When the stop was asked for.'),
  deliveredAt: z.iso
    .datetime({ offset: true })
    .nullable()
    .describe(
      'When the forwarder collected it for the session’s inbox, or null while it waits.',
    ),
  expiredAt: z.iso
    .datetime({ offset: true })
    .nullable()
    .describe(
      'When the stop stopped being offered to the forwarder because it went undelivered too long, or null. A stop with neither `deliveredAt` nor `expiredAt` is pending.',
    ),
});

/** `GET /api/agents/:reporterName/mailbox/stops`. */
export const missionStopsSchema = z.object({
  stops: z
    .array(agentStop.schema)
    .max(missionStopClaimLimit)
    .describe(
      'The `agent.stop` envelopes for sessions this key reported missions for that the forwarder has not acknowledged, oldest first. The same stops come back until they are acknowledged.',
    ),
});

/** `POST /api/agents/:reporterName/mailbox/stops/ack`. */
export const missionStopAckSchema = z.object({
  stopIds: z
    .array(z.uuid())
    .min(1)
    .max(missionStopClaimLimit)
    .describe(
      'The envelope `id` of each stop the forwarder has written to the session’s inbox.',
    ),
});

export const missionStopAckResultSchema = z.object({
  delivered: z.array(z.uuid()).describe('Stops now marked delivered.'),
  ignoredIds: z
    .array(z.uuid())
    .describe(
      'Ids that are not this key’s stops or are not waiting to be delivered, such as one acknowledged already.',
    ),
});

export type MissionStopRequestResponse = z.infer<
  typeof missionStopRequestResponseSchema
>;
export type ObjectiveMissionStop = z.infer<typeof objectiveMissionStopSchema>;
export type MissionStopAckResult = z.infer<typeof missionStopAckResultSchema>;
