import { z } from 'zod';

import type { ObjectiveMission } from '#src/missions/contracts/objective-mission.ts';
import type { MissionStatusRepository } from '#src/missions/repositories/mission-statuses/mission-status-repository.ts';
import { ObjectiveMissionScope } from '#src/missions/services/objective-mission-scope/objective-mission-scope.ts';
import { ObjectiveNotFoundError } from '#src/objectives/errors.ts';
import type { ObjectiveRecordReader } from '#src/objectives/repositories/objective-records/objective-record-reader.ts';

export interface ObjectiveMissions {
  /** The latest mission snapshot of the objective with tracker node id `objectiveId` among `userId`'s connections, or `null` when no mission has reported over it. Throws `ObjectiveNotFoundError` when the person has no such objective. */
  latest(props: {
    userId: string;
    objectiveId: string;
  }): Promise<ObjectiveMission | null>;
}

const storedObjectiveMissionsPropsSchema = z.object({
  objectives: z.custom<Pick<ObjectiveRecordReader, 'recordsFor'>>(),
  statuses: z.custom<Pick<MissionStatusRepository, 'latestFor'>>(),
});

/** Joins the objective to the snapshots by its URL, as it is read, since objectives are replaced on every sync and snapshots carry no tracker id. */
export class StoredObjectiveMissions implements ObjectiveMissions {
  private readonly objectives: Pick<ObjectiveRecordReader, 'recordsFor'>;
  private readonly statuses: Pick<MissionStatusRepository, 'latestFor'>;

  constructor(props: z.input<typeof storedObjectiveMissionsPropsSchema>) {
    const parsed = storedObjectiveMissionsPropsSchema.parse(props);
    this.objectives = parsed.objectives;
    this.statuses = parsed.statuses;
  }

  async latest(props: {
    userId: string;
    objectiveId: string;
  }): Promise<ObjectiveMission | null> {
    const connections = await this.objectives.recordsFor({
      connectedBy: props.userId,
    });
    const scope = StoredObjectiveMissions.scopeOf({
      connections,
      objectiveId: props.objectiveId,
    });
    const stored =
      scope === null
        ? null
        : await this.statuses.latestFor({
            ownerUserId: props.userId,
            ...scope,
          });
    return stored === null
      ? null
      : {
          sessionId: stored.sessionId,
          harness: stored.harness,
          repository: stored.repository === '' ? null : stored.repository,
          reportedAt: stored.emittedAt.toISOString(),
          status: stored.message.payload.status,
        };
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
