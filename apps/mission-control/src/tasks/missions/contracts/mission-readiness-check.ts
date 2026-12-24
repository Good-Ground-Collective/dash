import type { AssignedAgentProfile } from '#src/agent-profiles/services/agent-profile-lookup/assigned-agent-profile.ts';
import type {
  MissionReadinessReport,
  MissionReadinessResult,
} from '#src/tasks/missions/contracts/mission-readiness.ts';
import type { MissionObjective } from '#src/tasks/missions/contracts/mission-objective.ts';

/** The mission a person is about to start: what it works on, who runs it and where. */
export interface ProposedMission {
  ownerUserId: string;
  objective: MissionObjective;
  agent: AssignedAgentProfile;
  benchId: string | undefined;
  claudeTokenId: string | undefined;
  ticketsInFlight: number;
}

/** One thing a mission needs before it can run. */
export interface MissionReadinessCheck {
  readonly id: MissionReadinessReport['checks'][number]['id'];
  run(mission: ProposedMission): Promise<MissionReadinessResult>;
}
