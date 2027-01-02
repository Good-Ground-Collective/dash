import type {
  MissionReadinessReport,
  MissionReadinessResult,
} from '#src/tasks/missions/contracts/mission-readiness.ts';
import type { ProposedMission } from '#src/tasks/missions/contracts/proposed-mission.ts';

/** A check's row of the report, and what it found about a chat that prepares the objective. */
export interface MissionReadinessFinding extends MissionReadinessResult {
  /** Why a preparation chat can't run, whatever the row says about the mission. Absent or null when nothing here stops one. */
  chatBlocker?: string | null;
  /** True when this check found planning work a preparation chat could do. */
  preparationHelps?: boolean;
}

/** One thing a mission needs before it can run. */
export interface MissionReadinessCheck {
  readonly id: MissionReadinessReport['checks'][number]['id'];
  /** True when a preparation chat can't run either while this check has no answer. */
  readonly chatNeedsAnswer: boolean;
  run(mission: ProposedMission): Promise<MissionReadinessFinding>;
}
