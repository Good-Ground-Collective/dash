import { z } from 'zod';

import type { MissionStatusRecord } from '#src/missions/contracts/mission-status-record.ts';
import type {
  CoveringInitiative,
  ObjectiveMission,
} from '#src/missions/contracts/objective-mission.ts';
import type { MissionStatusRepository } from '#src/missions/repositories/mission-statuses/mission-status-repository.ts';
import type { MissionStopRepository } from '#src/missions/repositories/mission-stops/mission-stop-repository.ts';
import {
  CoveringInitiatives,
  type PlacedInitiative,
} from '#src/missions/services/covering-initiatives/covering-initiatives.ts';
import { ObjectiveMissionScope } from '#src/missions/services/objective-mission-scope/objective-mission-scope.ts';
import { ObjectiveNotFoundError } from '#src/objectives/errors.ts';
import type { ObjectiveRecordReader } from '#src/objectives/repositories/objective-records/objective-record-reader.ts';

/** A kept snapshot, and the initiative it is of when an epic is shown its initiative's. */
export interface KeptObjectiveMission {
  record: MissionStatusRecord;
  coveredBy: CoveringInitiative | null;
}

export interface ObjectiveMissions {
  /**
   * The latest mission snapshot of the objective with tracker node id `objectiveId` among the
   * workspace's connections, as `userId`'s sessions reported it, with the latest stop asked for
   * over its session. An epic with no snapshot of its own gets the newest one of the initiatives it
   * is in. `null` when no mission has reported over either. Throws `ObjectiveNotFoundError` when
   * the workspace has no such objective.
   */
  latest(props: {
    userId: string;
    workspaceId: string;
    objectiveId: string;
  }): Promise<ObjectiveMission | null>;
  /** The kept snapshot `latest` reads, as stored. Throws as `latest` does. */
  latestKept(props: {
    userId: string;
    workspaceId: string;
    objectiveId: string;
  }): Promise<KeptObjectiveMission | null>;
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
    const kept = await this.latestKept(props);
    if (kept === null) {
      return null;
    }
    const { record: stored, coveredBy } = kept;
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
      coveredBy,
    };
  }

  async latestKept(props: {
    userId: string;
    workspaceId: string;
    objectiveId: string;
  }): Promise<KeptObjectiveMission | null> {
    const connections = await this.objectives.recordsFor({
      workspaceId: props.workspaceId,
    });
    const scope = StoredObjectiveMissions.scopeOf({
      connections,
      objectiveId: props.objectiveId,
    });
    const own =
      scope === null
        ? null
        : await this.statuses.latestFor({
            ownerUserId: props.userId,
            ...scope,
          });
    if (own !== null) {
      return { record: own, coveredBy: null };
    }
    return this.newestCovering({
      userId: props.userId,
      placed: CoveringInitiatives.of({
        connections,
        epicId: props.objectiveId,
      }),
    });
  }

  private async newestCovering(props: {
    userId: string;
    placed: readonly PlacedInitiative[];
  }): Promise<KeptObjectiveMission | null> {
    const found = await Promise.all(
      props.placed.map(async ({ initiative, match }) => {
        const record = await this.statuses.latestFor({
          ownerUserId: props.userId,
          ...match,
        });
        return record === null ? [] : [{ record, coveredBy: initiative }];
      }),
    );
    const [newest] = found
      .flat()
      .sort(
        (a, b) => b.record.emittedAt.getTime() - a.record.emittedAt.getTime(),
      );
    return newest ?? null;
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
