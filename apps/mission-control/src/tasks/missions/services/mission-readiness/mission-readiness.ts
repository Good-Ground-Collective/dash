import { z } from 'zod';

import { AgentProfileNotFoundError } from '#src/agent-profiles/errors.ts';
import type { AgentProfileLookup } from '#src/agent-profiles/services/agent-profile-lookup/agent-profile-lookup.ts';
import type {
  ChatBlockingReadinessCheck,
  MissionReadinessCheck,
  MissionReadinessFinding,
} from '#src/tasks/missions/contracts/mission-readiness-check.ts';
import type {
  CheckFailureLog,
  MissionReadinessRequest,
} from '#src/tasks/missions/contracts/mission-readiness-request.ts';
import type { MissionReadinessReport } from '#src/tasks/missions/contracts/mission-readiness.ts';
import type { ProposedMission } from '#src/tasks/missions/contracts/proposed-mission.ts';
import type { MissionObjectives } from '#src/tasks/missions/services/mission-objectives/mission-objectives.ts';
import { objectiveRepositories } from '#src/tasks/missions/services/objective-repositories/objective-repositories.ts';

const checkedMissionReadinessPropsSchema = z.object({
  objectives: z.custom<MissionObjectives>(),
  agents: z.custom<Pick<AgentProfileLookup, 'forWorkspace'>>(),
  checks: z.custom<readonly MissionReadinessCheck[]>(),
});

/** How long a check has to answer before it counts as failed. */
const checkTimeoutMilliseconds = 5000;

/** How a preparation chat's reason names a check that gave no answer. */
const chatBlockingCheckNames = {
  breakdown: 'ticket breakdown',
  github: 'GitHub',
  bench: 'bench',
  claude: 'Claude token',
} satisfies Record<ChatBlockingReadinessCheck['id'], string>;

export interface MissionReadiness {
  /**
   * Whether the mission can run, check by check in the order given, and whether a chat could
   * prepare its objective. Rejects with
   * `ObjectiveNotFoundError` for an objective the person can't read and with
   * `AgentProfileNotFoundError` for an agent that is unknown, archived or another workspace's.
   */
  of(request: MissionReadinessRequest): Promise<MissionReadinessReport>;
}

/** Runs the checks at once, each against its own time limit, so none hides or holds up another. */
export class CheckedMissionReadiness implements MissionReadiness {
  private readonly objectives: MissionObjectives;
  private readonly agents: Pick<AgentProfileLookup, 'forWorkspace'>;
  private readonly checks: readonly MissionReadinessCheck[];

  constructor(props: z.input<typeof checkedMissionReadinessPropsSchema>) {
    const parsed = checkedMissionReadinessPropsSchema.parse(props);
    this.objectives = parsed.objectives;
    this.agents = parsed.agents;
    this.checks = parsed.checks;
  }

  async of(request: MissionReadinessRequest): Promise<MissionReadinessReport> {
    const mission = await this.proposed(request);
    const findings = await Promise.all(
      this.checks.map(async (check) => ({
        id: check.id,
        ...(await this.answer({ check, mission, log: request.log })),
      })),
    );

    const checks = findings.map(({ id, status, detail }) => ({
      id,
      status,
      detail,
    }));
    return {
      ready: checks.every(({ status }) => status !== 'fail'),
      checks,
      preparation: CheckedMissionReadiness.preparation(mission, findings),
    };
  }

  private async proposed(
    request: MissionReadinessRequest,
  ): Promise<ProposedMission> {
    const { ownerUserId, workspaceId, agentId, ticketsInFlight } = request;
    const objective = await this.objectives.find({
      workspaceId,
      id: request.objectiveId,
    });
    const agent = await this.agents.forWorkspace({
      workspaceId,
      agentProfileId: agentId,
    });
    if (agent === null || agent.archived) {
      throw new AgentProfileNotFoundError({ agentProfileId: agentId });
    }
    return {
      ownerUserId,
      workspaceId,
      objective,
      agent,
      pickedRepository: request.repository,
      benchId: request.benchId,
      claudeTokenId: request.claudeTokenId,
      ticketsInFlight,
    };
  }

  private async answer(props: {
    check: MissionReadinessCheck;
    mission: ProposedMission;
    log: CheckFailureLog;
  }): Promise<MissionReadinessFinding> {
    let timer: NodeJS.Timeout | undefined;
    const timedOut = new Promise<MissionReadinessFinding>((resolve) => {
      timer = setTimeout(() => {
        resolve(
          CheckedMissionReadiness.unanswered(
            props.check,
            `did not answer within ${checkTimeoutMilliseconds / 1000} seconds.`,
          ),
        );
      }, checkTimeoutMilliseconds);
    });
    try {
      return await Promise.race([props.check.run(props.mission), timedOut]);
    } catch (error) {
      props.log.error(
        { err: error, check: props.check.id },
        'A mission readiness check failed to run',
      );
      return CheckedMissionReadiness.unanswered(
        props.check,
        'could not be run.',
      );
    } finally {
      clearTimeout(timer);
    }
  }

  /** The first blocker in the order of the checks is the reason a chat can't run. */
  private static preparation(
    mission: ProposedMission,
    findings: readonly MissionReadinessFinding[],
  ): MissionReadinessReport['preparation'] {
    const reason =
      findings.find(({ chatBlocker }) => chatBlocker !== undefined)
        ?.chatBlocker ?? null;
    return {
      helps: findings.some(({ preparationHelps }) => preparationHelps),
      available: reason === null,
      reason,
      ...objectiveRepositories.choiceFor(mission.objective),
    };
  }

  /** A failed row for a check that gave no answer, `failure` saying how. */
  private static unanswered(
    check: MissionReadinessCheck,
    failure: string,
  ): MissionReadinessFinding {
    return {
      status: 'fail',
      detail: `This check ${failure}`,
      chatBlocker: check.blocksChatWhenUnanswered
        ? `The ${chatBlockingCheckNames[check.id]} check ${failure}`
        : undefined,
    };
  }
}
