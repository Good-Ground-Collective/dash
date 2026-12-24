import { z } from 'zod';

import { AgentProfileNotFoundError } from '#src/agent-profiles/errors.ts';
import type { AgentProfileLookup } from '#src/agent-profiles/services/agent-profile-lookup/agent-profile-lookup.ts';
import type {
  MissionReadinessCheck,
  ProposedMission,
} from '#src/tasks/missions/contracts/mission-readiness-check.ts';
import type {
  MissionReadinessReport,
  MissionReadinessResult,
} from '#src/tasks/missions/contracts/mission-readiness.ts';
import type { MissionObjectives } from '#src/tasks/missions/services/mission-objectives/mission-objectives.ts';

const checkedMissionReadinessPropsSchema = z.object({
  objectives: z.custom<MissionObjectives>(),
  agents: z.custom<Pick<AgentProfileLookup, 'forOwner'>>(),
  checks: z.custom<readonly MissionReadinessCheck[]>(),
  timeoutMilliseconds: z.number().int().positive().default(5000),
});

/** Where a check's error is written, since the answer says only that it failed. */
export interface CheckFailureLog {
  error(details: { err: unknown; check: string }, message: string): void;
}

export interface MissionReadinessRequest {
  ownerUserId: string;
  objectiveId: string;
  agentId: string;
  benchId?: string | undefined;
  claudeTokenId?: string | undefined;
  ticketsInFlight: number;
  log: CheckFailureLog;
}

export interface MissionReadiness {
  /**
   * Whether the mission can run, check by check in the order given. Rejects with
   * `ObjectiveNotFoundError` for an objective the person can't read and with
   * `AgentProfileNotFoundError` for an agent that is unknown, archived or another person's.
   */
  of(request: MissionReadinessRequest): Promise<MissionReadinessReport>;
}

/** Runs the checks at once, each against its own time limit, so none hides or holds up another. */
export class CheckedMissionReadiness implements MissionReadiness {
  private readonly objectives: MissionObjectives;
  private readonly agents: Pick<AgentProfileLookup, 'forOwner'>;
  private readonly checks: readonly MissionReadinessCheck[];
  private readonly timeoutMilliseconds: number;

  constructor(props: z.input<typeof checkedMissionReadinessPropsSchema>) {
    const parsed = checkedMissionReadinessPropsSchema.parse(props);
    this.objectives = parsed.objectives;
    this.agents = parsed.agents;
    this.checks = parsed.checks;
    this.timeoutMilliseconds = parsed.timeoutMilliseconds;
  }

  async of(request: MissionReadinessRequest): Promise<MissionReadinessReport> {
    const mission = await this.proposed(request);
    const checks = await Promise.all(
      this.checks.map(async (check) => ({
        id: check.id,
        ...(await this.answer({ check, mission, log: request.log })),
      })),
    );
    return { ready: checks.every(({ status }) => status !== 'fail'), checks };
  }

  private async proposed(
    request: MissionReadinessRequest,
  ): Promise<ProposedMission> {
    const { ownerUserId, agentId, ticketsInFlight } = request;
    const objective = await this.objectives.find({
      userId: ownerUserId,
      id: request.objectiveId,
    });
    const agent = await this.agents.forOwner({
      ownerUserId,
      agentProfileId: agentId,
    });
    if (agent === null || agent.archived) {
      throw new AgentProfileNotFoundError({ agentProfileId: agentId });
    }
    return {
      ownerUserId,
      objective,
      agent,
      benchId: request.benchId,
      claudeTokenId: request.claudeTokenId,
      ticketsInFlight,
    };
  }

  private async answer(props: {
    check: MissionReadinessCheck;
    mission: ProposedMission;
    log: CheckFailureLog;
  }): Promise<MissionReadinessResult> {
    let timer: NodeJS.Timeout | undefined;
    const timedOut = new Promise<MissionReadinessResult>((resolve) => {
      timer = setTimeout(() => {
        resolve({
          status: 'fail',
          detail: `This check did not answer within ${this.timeoutMilliseconds / 1000} seconds.`,
        });
      }, this.timeoutMilliseconds);
    });
    try {
      return await Promise.race([props.check.run(props.mission), timedOut]);
    } catch (error) {
      props.log.error(
        { err: error, check: props.check.id },
        'A mission readiness check failed to run',
      );
      return { status: 'fail', detail: 'This check could not be run.' };
    } finally {
      clearTimeout(timer);
    }
  }
}
