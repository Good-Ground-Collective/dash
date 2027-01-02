import type {
  MissionReadinessReport,
  MissionReadinessResult,
} from '#src/tasks/missions/contracts/mission-readiness.ts';
import type { ProposedMission } from '#src/tasks/missions/contracts/proposed-mission.ts';

/** A check's row of the report, and what it found about a chat that prepares the objective. */
export interface MissionReadinessFinding extends MissionReadinessResult {
  /** Why a preparation chat can't run, whatever the row says about the mission. Absent when nothing here stops a chat. */
  chatBlocker?: string | undefined;
  /** True when this check found planning work a preparation chat could do. */
  preparationHelps?: boolean;
}

export type MissionReadinessCheckId =
  MissionReadinessReport['checks'][number]['id'];

/** One thing a mission needs before it can run, whose missing answer stops a preparation chat too. */
export interface ChatBlockingReadinessCheck {
  readonly id: Exclude<MissionReadinessCheckId, 'host'>;
  /** A preparation chat can't run either while this check has no answer. */
  readonly blocksChatWhenUnanswered: true;
  run(mission: ProposedMission): Promise<MissionReadinessFinding>;
}

/** The Mac host check, which only the mission needs: a preparation chat can run while it has no answer. */
export interface ChatIgnoredReadinessCheck {
  readonly id: 'host';
  readonly blocksChatWhenUnanswered: false;
  run(mission: ProposedMission): Promise<MissionReadinessFinding>;
}

/** One thing a mission needs before it can run. */
export type MissionReadinessCheck =
  ChatBlockingReadinessCheck | ChatIgnoredReadinessCheck;
