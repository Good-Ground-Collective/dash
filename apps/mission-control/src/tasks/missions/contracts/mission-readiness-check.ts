import type {
  MissionReadinessReport,
  MissionReadinessResult,
} from '#src/tasks/missions/contracts/mission-readiness.ts';
import type { ProposedMission } from '#src/tasks/missions/contracts/proposed-mission.ts';

/** One thing a mission needs before it can run. */
export interface MissionReadinessCheck {
  readonly id: MissionReadinessReport['checks'][number]['id'];
  run(mission: ProposedMission): Promise<MissionReadinessResult>;
}
