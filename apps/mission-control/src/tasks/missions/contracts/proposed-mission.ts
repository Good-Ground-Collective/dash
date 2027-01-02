import type { AssignedAgentProfile } from '#src/agent-profiles/services/agent-profile-lookup/assigned-agent-profile.ts';
import type { MissionObjective } from '#src/tasks/missions/contracts/mission-objective.ts';

/** The mission a person is about to start: what it works on, who runs it and where. */
export interface ProposedMission {
  ownerUserId: string;
  workspaceId: string;
  objective: MissionObjective;
  agent: AssignedAgentProfile;
  pickedRepository: string | undefined;
  benchId: string | undefined;
  claudeTokenId: string | undefined;
  ticketsInFlight: number;
}
