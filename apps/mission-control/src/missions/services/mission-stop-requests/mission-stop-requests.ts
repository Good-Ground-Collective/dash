import { randomUUID } from 'node:crypto';

import {
  type AgentStop,
  agentStop,
} from '@good-ground-collective/agentic-communication-standards';
import { z } from 'zod';

import type {
  MissionStopRequestResponse,
  MissionTaskStops,
} from '#src/missions/contracts/mission-stop.ts';
import {
  MissionCompleteError,
  MissionNotFoundError,
} from '#src/missions/errors.ts';
import type { MissionStopRepository } from '#src/missions/repositories/mission-stops/mission-stop-repository.ts';
import type { MissionUpdates } from '#src/missions/services/mission-updates/mission-updates.ts';
import type { ObjectiveMissions } from '#src/missions/services/objective-missions/objective-missions.ts';

const storedMissionStopRequestsPropsSchema = z.object({
  missions: z.custom<Pick<ObjectiveMissions, 'latestKept'>>(),
  stops: z.custom<Pick<MissionStopRepository, 'request'>>(),
  updates: z.custom<MissionUpdates>(),
  missionTasks: z.custom<MissionTaskStops>(),
});

export interface MissionStopRequests {
  /**
   * Stops the person's own open mission task for the objective, in whichever workspace it is, and
   * answers with that task's id, or `null` when they have none. It needs no workspace, so a person
   * can always stop their own work.
   */
  stopOwnTask(props: {
    userId: string;
    objectiveId: string;
  }): Promise<MissionStopRequestResponse | null>;

  /**
   * For a person with no open mission task on the objective. Queues an `agent.stop` for the
   * session of the person's latest mission over the workspace's objective `objectiveId`, addressed
   * to the key that reported it, and answers it; while one is pending for that key and session,
   * answers that one and queues nothing. An epic shown its initiative's mission stops the person's
   * open task on that initiative instead, so the whole initiative mission stops. Throws
   * `ObjectiveNotFoundError` for an objective the workspace has not got, `MissionNotFoundError`
   * when no mission has reported over it, and `MissionCompleteError` when the mission is complete.
   */
  request(props: {
    userId: string;
    workspaceId: string;
    objectiveId: string;
  }): Promise<MissionStopRequestResponse>;
}

/** Stores stop requests and, once a new one has committed, announces `mission.updated` to the person who asked. */
export class StoredMissionStopRequests implements MissionStopRequests {
  private readonly missions: Pick<ObjectiveMissions, 'latestKept'>;
  private readonly stops: Pick<MissionStopRepository, 'request'>;
  private readonly updates: MissionUpdates;
  private readonly missionTasks: MissionTaskStops;

  constructor(props: z.input<typeof storedMissionStopRequestsPropsSchema>) {
    const parsed = storedMissionStopRequestsPropsSchema.parse(props);
    this.missions = parsed.missions;
    this.stops = parsed.stops;
    this.updates = parsed.updates;
    this.missionTasks = parsed.missionTasks;
  }

  async request(props: {
    userId: string;
    workspaceId: string;
    objectiveId: string;
  }): Promise<MissionStopRequestResponse> {
    const kept = await this.missions.latestKept(props);
    if (kept === null) {
      throw new MissionNotFoundError();
    }
    const { record: mission, coveredBy } = kept;
    const covering =
      coveredBy === null
        ? null
        : await this.stopOwnTask({
            userId: props.userId,
            objectiveId: coveredBy.id,
          });
    if (covering !== null) {
      return covering;
    }
    if (mission.message.payload.status.complete) {
      throw new MissionCompleteError();
    }

    const message = StoredMissionStopRequests.envelope({
      sessionId: mission.sessionId,
    });
    const result = await this.stops.request({
      id: message.id,
      sessionId: mission.sessionId,
      reportedBy: mission.reportedBy,
      requestedByUserId: props.userId,
      repository: mission.repository,
      scopeKind: mission.scopeKind,
      scopeId: mission.scopeId,
      message,
      requestedAt: new Date(message.emittedAt),
    });
    if (result.kind === 'requested') {
      this.updates.announce({
        userId: props.userId,
        repository: mission.repository,
        scopeKind: mission.scopeKind,
        scopeId: mission.scopeId,
        what: 'a requested mission stop',
      });
    }
    return {
      stop: {
        id: result.stop.id,
        requestedAt: result.stop.requestedAt.toISOString(),
      },
    };
  }

  async stopOwnTask(props: {
    userId: string;
    objectiveId: string;
  }): Promise<MissionStopRequestResponse | null> {
    const stopped = await this.missionTasks.stopForObjective(props);
    return stopped === null
      ? null
      : {
          stop: {
            id: stopped.taskId,
            requestedAt: stopped.requestedAt.toISOString(),
          },
        };
  }

  /** The `agent.stop` for the whole session, with a fresh id and the current UTC time. */
  private static envelope(props: { sessionId: string }): AgentStop {
    return agentStop.schema.parse({
      schemaVersion: agentStop.version,
      kind: agentStop.kind,
      id: randomUUID(),
      emittedAt: new Date().toISOString(),
      payload: { sessionId: props.sessionId },
    });
  }
}
