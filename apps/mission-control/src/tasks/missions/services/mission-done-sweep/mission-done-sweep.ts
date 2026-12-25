import { z } from 'zod';

import type { MissionTaskStops } from '#src/missions/contracts/mission-stop.ts';
import { ObjectiveHolding } from '#src/objectives/definitions/objective-holding/objective-holding.ts';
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

export interface MissionDoneSweep {
  /**
   * Stops every open mission whose objective was closed or done in its tracker, and answers how
   * many it newly asked to stop. A mission is judged by the objectives of its bench's workspace.
   * One whose objective is no longer synced there is left alone, as is one whose bench was
   * removed, which the task sweep ends.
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
    const byWorkspace = Map.groupBy(
      await this.missions.allOpen(),
      ({ workspaceId }) => workspaceId,
    );

    let stopped = 0;
    for (const [workspaceId, missions] of byWorkspace) {
      if (workspaceId !== null) {
        stopped += await this.stopFinished(
          workspaceId,
          missions.map(({ task }) => task),
        );
      }
    }
    return stopped;
  }

  private async stopFinished(
    workspaceId: string,
    missions: readonly Task[],
  ): Promise<number> {
    const connections = await this.objectives.placementsFor({ workspaceId });

    let stopped = 0;
    for (const { ownerUserId, mission, stopRequestedAt } of missions) {
      if (
        mission === null ||
        !StoredMissionDoneSweep.isFinished(connections, mission.objectiveId)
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

  private static isFinished(
    connections: readonly ConnectionPlacements[],
    objectiveId: string,
  ): boolean {
    const record = ObjectiveHolding.recordOf(connections, objectiveId)?.record;
    return (
      record !== undefined &&
      (record.state === 'closed' ||
        record.stage === 'done' ||
        record.stage === 'wont_do')
    );
  }
}
