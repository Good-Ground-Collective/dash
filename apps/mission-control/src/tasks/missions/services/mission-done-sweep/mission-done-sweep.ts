import { z } from 'zod';

import type { MissionTaskStops } from '#src/missions/contracts/mission-stop.ts';
import type {
  ConnectionPlacements,
  ObjectiveRecordReader,
} from '#src/objectives/repositories/objective-records/objective-record-reader.ts';
import type { Task } from '#src/tasks/contracts/task.ts';
import type { MissionRunControlRepository } from '#src/tasks/repositories/tasks/mission-run-control-repository.ts';

const storedMissionDoneSweepPropsSchema = z.object({
  missions: z.custom<Pick<MissionRunControlRepository, 'allOpen'>>(),
  objectives: z.custom<Pick<ObjectiveRecordReader, 'placementsFor'>>(),
  stops: z.custom<MissionTaskStops>(),
});

type PlacementRecords = ConnectionPlacements['records'];

export interface MissionDoneSweep {
  /**
   * Stops every open mission whose objective was closed or done in its tracker, and answers how
   * many it newly asked to stop. A mission whose objective is no longer synced is left alone.
   */
  run(): Promise<number>;
}

export class StoredMissionDoneSweep implements MissionDoneSweep {
  private readonly missions: Pick<MissionRunControlRepository, 'allOpen'>;
  private readonly objectives: Pick<ObjectiveRecordReader, 'placementsFor'>;
  private readonly stops: MissionTaskStops;

  constructor(props: z.input<typeof storedMissionDoneSweepPropsSchema>) {
    const parsed = storedMissionDoneSweepPropsSchema.parse(props);
    this.missions = parsed.missions;
    this.objectives = parsed.objectives;
    this.stops = parsed.stops;
  }

  async run(): Promise<number> {
    const byOwner = Map.groupBy(
      await this.missions.allOpen(),
      (mission) => mission.ownerUserId,
    );

    let stopped = 0;
    for (const [ownerUserId, missions] of byOwner) {
      stopped += await this.stopFinished(ownerUserId, missions);
    }
    return stopped;
  }

  private async stopFinished(
    ownerUserId: string,
    missions: readonly Task[],
  ): Promise<number> {
    const connections = await this.objectives.placementsFor({
      connectedBy: ownerUserId,
    });
    const records = connections.map((connection) => connection.records);

    let stopped = 0;
    for (const { mission, stopRequestedAt } of missions) {
      if (
        mission === null ||
        !StoredMissionDoneSweep.isFinished(records, mission.objectiveId)
      ) {
        continue;
      }
      const asked = await this.stops.stopForObjective({
        userId: ownerUserId,
        objectiveId: mission.objectiveId,
      });
      stopped += asked !== null && stopRequestedAt === null ? 1 : 0;
    }
    return stopped;
  }

  /**
   * Reads the record `ObjectiveHolding` would take: an initiative before an epic, from the first
   * connection that holds it.
   */
  private static isFinished(
    connections: readonly Pick<PlacementRecords, 'initiatives' | 'epics'>[],
    objectiveId: string,
  ): boolean {
    const record = [
      ...connections.flatMap(({ initiatives }) => initiatives),
      ...connections.flatMap(({ epics }) => epics),
    ].find(({ nodeId }) => nodeId === objectiveId);
    return (
      record !== undefined &&
      (record.state === 'closed' ||
        record.stage === 'done' ||
        record.stage === 'wont_do')
    );
  }
}
