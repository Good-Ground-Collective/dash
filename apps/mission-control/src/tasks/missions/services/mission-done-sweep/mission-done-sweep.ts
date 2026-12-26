import { z } from 'zod';

import { ObjectiveHolding } from '#src/objectives/definitions/objective-holding/objective-holding.ts';
import type {
  ConnectionPlacements,
  ObjectiveRecordReader,
} from '#src/objectives/repositories/objective-records/objective-record-reader.ts';
import type { Task } from '#src/tasks/contracts/task.ts';
import type { MissionRunControls } from '#src/tasks/missions/services/mission-run-controls/mission-run-controls.ts';
import type { MissionRunControlRepository } from '#src/tasks/repositories/tasks/mission-run-control-repository.ts';

const storedMissionDoneSweepPropsSchema = z.object({
  missions: z.custom<Pick<MissionRunControlRepository, 'allOpen'>>(),
  objectives: z.custom<Pick<ObjectiveRecordReader, 'placementsFor'>>(),
  stops: z.custom<Pick<MissionRunControls, 'stopOpenMission'>>(),
});

export interface MissionDoneSweep {
  /**
   * Stops every open mission whose objective was closed or done in its tracker, and answers how
   * many it newly asked to stop. A mission is judged by the objectives of its own workspace, and
   * one whose objective is no longer synced there is left alone.
   */
  run(): Promise<number>;
}

export class StoredMissionDoneSweep implements MissionDoneSweep {
  private readonly missions: Pick<MissionRunControlRepository, 'allOpen'>;
  private readonly objectives: Pick<ObjectiveRecordReader, 'placementsFor'>;
  private readonly stops: Pick<MissionRunControls, 'stopOpenMission'>;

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
      stopped += await this.stopFinished(workspaceId, missions);
    }
    return stopped;
  }

  private async stopFinished(
    workspaceId: string,
    missions: readonly Task[],
  ): Promise<number> {
    const connections = await this.objectives.placementsFor({ workspaceId });

    let stopped = 0;
    for (const task of missions) {
      if (
        task.mission === null ||
        !StoredMissionDoneSweep.isFinished(
          connections,
          task.mission.objectiveId,
        )
      ) {
        continue;
      }
      const asked = await this.stops.stopOpenMission(task);
      stopped += asked !== null && task.stopRequestedAt === null ? 1 : 0;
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
