import { z } from 'zod';

import type { AgentGithubGrants } from '#src/agent-profiles/services/agent-github-grants/agent-github-grants.ts';
import { ObjectiveMissionScope } from '#src/missions/services/objective-mission-scope/objective-mission-scope.ts';
import type { MissionObjective } from '#src/tasks/missions/contracts/mission-objective.ts';
import type { MissionReadinessCheck } from '#src/tasks/missions/contracts/mission-readiness-check.ts';
import type { MissionReadinessResult } from '#src/tasks/missions/contracts/mission-readiness.ts';
import type { ProposedMission } from '#src/tasks/missions/contracts/proposed-mission.ts';
import { GithubIssueReference } from '#src/tasks/missions/definitions/github-issue-reference/github-issue-reference.ts';

const agentGithubCheckPropsSchema = z.object({
  grants: z.custom<AgentGithubGrants>(),
});

/** The agent's GitHub identity can push branches and open pull requests where the tickets live. */
export class AgentGithubCheck implements MissionReadinessCheck {
  readonly id = 'github';
  private readonly grants: AgentGithubGrants;

  constructor(props: z.input<typeof agentGithubCheckPropsSchema>) {
    this.grants = agentGithubCheckPropsSchema.parse(props).grants;
  }

  async run(mission: ProposedMission): Promise<MissionReadinessResult> {
    const grant = await this.grants.of({
      workspaceId: mission.workspaceId,
      agentProfileId: mission.agent.id,
    });
    if (grant.state === 'not_connected') {
      return { status: 'fail', detail: 'The agent has no GitHub identity.' };
    }
    if (grant.state === 'broken') {
      return {
        status: 'fail',
        detail: `The agent’s GitHub identity is broken. ${grant.reason}`,
      };
    }

    const covered = new Set(
      grant.repositories.map((repository) => repository.toLowerCase()),
    );
    const outside = AgentGithubCheck.targets(mission.objective).filter(
      (repository) => !covered.has(repository.toLowerCase()),
    );
    if (outside.length > 0) {
      return {
        status: 'fail',
        detail: `The agent’s GitHub App is not installed on ${outside.join(', ')}.`,
      };
    }

    const lacking = [
      ...(grant.permissions.contents === 'write' ? [] : ['contents: write']),
      ...(grant.permissions.pullRequests === 'write'
        ? []
        : ['pull_requests: write']),
    ];
    return lacking.length === 0
      ? { status: 'pass', detail: null }
      : {
          status: 'fail',
          detail: `The agent’s GitHub App lacks ${lacking.join(' and ')}.`,
        };
  }

  /**
   * An epic is checked against its own repository only, the one its mission scope
   * (`ObjectiveMissionScope`) names, even when a ticket of it lives in another repository. An
   * initiative is checked against its tickets' repositories. A Jira objective names none.
   */
  private static targets(objective: MissionObjective): string[] {
    if (objective.level === 'epic') {
      const repository = ObjectiveMissionScope.of(objective)?.repository;
      return repository === undefined ? [] : [repository];
    }
    const named = objective.tickets.flatMap(
      ({ url }) => GithubIssueReference.of(url)?.repository ?? [],
    );
    return [...new Set(named)].toSorted();
  }
}
