import { z } from 'zod';

import type { MissionStatusRecord } from '#src/missions/contracts/mission-status-record.ts';
import type { ObjectiveMission } from '#src/missions/contracts/objective-mission.ts';
import type { MissionStatusRepository } from '#src/missions/repositories/mission-statuses/mission-status-repository.ts';
import type { MissionStopRepository } from '#src/missions/repositories/mission-stops/mission-stop-repository.ts';
import { ObjectiveMissionScope } from '#src/missions/services/objective-mission-scope/objective-mission-scope.ts';
import { ObjectiveNotFoundError } from '#src/objectives/errors.ts';
import type { ObjectiveRecordReader } from '#src/objectives/repositories/objective-records/objective-record-reader.ts';

export interface ObjectiveMissions {
  /** The latest mission snapshot of the objective with tracker node id `objectiveId` among the workspace's connections, as `userId`'s sessions reported it, with the latest stop asked for over its session, or `null` when no mission has reported over it. Throws `ObjectiveNotFoundError` when the workspace has no such objective. */
  latest(props: {
    userId: string;
    workspaceId: string;
    objectiveId: string;
  }): Promise<ObjectiveMission | null>;
  /** The kept snapshot `latest` reads, as stored. Throws as `latest` does. */
  latestRecord(props: {
    userId: string;
    workspaceId: string;
    objectiveId: string;
  }): Promise<MissionStatusRecord | null>;
}

const storedObjectiveMissionsPropsSchema = z.object({
  objectives: z.custom<Pick<ObjectiveRecordReader, 'recordsFor'>>(),
  statuses: z.custom<Pick<MissionStatusRepository, 'latestFor'>>(),
  stops: z.custom<Pick<MissionStopRepository, 'latestFor'>>(),
});

/** Joins the objective to the snapshots by its URL, as it is read, since objectives are replaced on every sync and snapshots carry no tracker id. */
export class StoredObjectiveMissions implements ObjectiveMissions {
  private readonly objectives: Pick<ObjectiveRecordReader, 'recordsFor'>;
  private readonly statuses: Pick<MissionStatusRepository, 'latestFor'>;
  private readonly stops: Pick<MissionStopRepository, 'latestFor'>;

  constructor(props: z.input<typeof storedObjectiveMissionsPropsSchema>) {
    const parsed = storedObjectiveMissionsPropsSchema.parse(props);
    this.objectives = parsed.objectives;
    this.statuses = parsed.statuses;
    this.stops = parsed.stops;
  }

  async latest(props: {
    userId: string;
    workspaceId: string;
    objectiveId: string;
  }): Promise<ObjectiveMission | null> {
    const stored = await this.latestRecord(props);
    if (stored === null) {
      return null;
    }
    const stop = await this.stops.latestFor({
      reportedBy: stored.reportedBy,
      sessionId: stored.sessionId,
    });
    return {
      sessionId: stored.sessionId,
      harness: stored.harness,
      repository: stored.repository === '' ? null : stored.repository,
      reportedAt: stored.emittedAt.toISOString(),
      receivedAt: stored.receivedAt.toISOString(),
      status: stored.message.payload.status,
      stop:
        stop === null
          ? null
          : {
              requestedAt: stop.requestedAt.toISOString(),
              deliveredAt: stop.deliveredAt?.toISOString() ?? null,
              expiredAt: stop.expiredAt?.toISOString() ?? null,
            },
    };
  }

  async latestRecord(props: {
    userId: string;
    workspaceId: string;
    objectiveId: string;
  }): Promise<MissionStatusRecord | null> {
    const connections = await this.objectives.recordsFor({
      workspaceId: props.workspaceId,
    });
    const scope = StoredObjectiveMissions.scopeOf({
      connections,
      objectiveId: props.objectiveId,
    });
    return scope === null
      ? null
      : this.statuses.latestFor({ ownerUserId: props.userId, ...scope });
  }

  private static scopeOf(props: {
    connections: Awaited<ReturnType<ObjectiveRecordReader['recordsFor']>>;
    objectiveId: string;
  }): ReturnType<typeof ObjectiveMissionScope.of> {
    for (const { provider, records } of props.connections) {
      const initiative = records.initiatives.find(
        ({ nodeId }) => nodeId === props.objectiveId,
      );
      const epic = records.epics.find(
        ({ nodeId }) => nodeId === props.objectiveId,
      );
      const found =
        initiative === undefined
          ? epic === undefined
            ? null
            : { level: 'epic' as const, url: epic.url }
          : { level: 'initiative' as const, url: initiative.url };
      if (found !== null) {
        return ObjectiveMissionScope.of({ provider, ...found });
      }
    }
    throw new ObjectiveNotFoundError({ id: props.objectiveId });
  }
}
