import { z } from 'zod';

import type { GithubAppInstallationGrant } from '#src/agent-profiles/contracts/github-app-minting.ts';
import type { AgentGithubGrants } from '#src/agent-profiles/services/agent-github-grants/agent-github-grants.ts';
import type { MissionObjective } from '#src/tasks/missions/contracts/mission-objective.ts';
import type {
  ChatBlockingReadinessCheck,
  MissionReadinessFinding,
} from '#src/tasks/missions/contracts/mission-readiness-check.ts';
import type { MissionReadinessResult } from '#src/tasks/missions/contracts/mission-readiness.ts';
import type { ProposedMission } from '#src/tasks/missions/contracts/proposed-mission.ts';
import { objectiveRepositories } from '#src/tasks/missions/services/objective-repositories/objective-repositories.ts';

const permissionList = new Intl.ListFormat('en-GB', { type: 'conjunction' });

const agentGithubCheckPropsSchema = z.object({
  grants: z.custom<AgentGithubGrants>(),
});

/**
 * The agent's GitHub identity can push branches and open pull requests in the repositories the
 * objective names. For GitHub work it can also write issues, and organization projects for an
 * initiative. Whatever fails it also stops a preparation chat.
 */
export class AgentGithubCheck implements ChatBlockingReadinessCheck {
  readonly id = 'github';
  readonly blocksChatWhenUnanswered = true;
  private readonly grants: AgentGithubGrants;

  constructor(props: z.input<typeof agentGithubCheckPropsSchema>) {
    this.grants = agentGithubCheckPropsSchema.parse(props).grants;
  }

  async run(mission: ProposedMission): Promise<MissionReadinessFinding> {
    const result = await this.judge(mission);

    return result.status === 'fail'
      ? { ...result, chatBlocker: result.detail ?? undefined }
      : result;
  }

  private async judge(
    mission: ProposedMission,
  ): Promise<MissionReadinessResult> {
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
    const targets = AgentGithubCheck.targets(mission.objective);
    const outside = targets.filter(
      (repository) => !covered.has(repository.toLowerCase()),
    );
    if (outside.length > 0) {
      return {
        status: 'fail',
        detail: `The agent’s GitHub App is not installed on ${outside.join(', ')}.`,
      };
    }

    const lacking = AgentGithubCheck.lacking(
      grant.permissions,
      mission.objective,
    );
    if (lacking.length > 0) {
      return {
        status: 'fail',
        detail: `The agent’s GitHub App lacks ${permissionList.format(lacking)}.`,
      };
    }

    const { provider, level } = mission.objective;
    if (
      provider === 'github' &&
      level === 'initiative' &&
      targets.length === 0
    ) {
      return covered.size === 0
        ? {
            status: 'fail',
            detail: 'The agent’s GitHub App covers no repository.',
          }
        : { status: 'warn', detail: 'No repository is named yet.' };
    }
    return { status: 'pass', detail: null };
  }

  /**
   * An epic is checked against its own repository only, even when a ticket of it lives in another
   * repository. An initiative is checked against the repositories of its open tickets and its open
   * epics. A Jira objective names none.
   */
  private static targets(objective: MissionObjective): string[] {
    if (objective.level === 'epic') {
      const repository = objectiveRepositories.own(objective);
      return repository === null ? [] : [repository];
    }
    return objectiveRepositories.namedBy([
      ...objective.tickets,
      ...objective.epics,
    ]);
  }

  /** The permissions the objective's work needs and the installation has no write access to. */
  private static lacking(
    permissions: GithubAppInstallationGrant['permissions'],
    { provider, level }: MissionObjective,
  ): string[] {
    const tracksOnGithub = provider === 'github';
    const needed = [
      { name: 'contents: write', access: permissions.contents },
      { name: 'pull_requests: write', access: permissions.pullRequests },
      ...(tracksOnGithub
        ? [{ name: 'issues: write', access: permissions.issues }]
        : []),
      ...(tracksOnGithub && level === 'initiative'
        ? [
            {
              name: 'organization_projects: write',
              access: permissions.organizationProjects,
            },
          ]
        : []),
    ];
    return needed
      .filter(({ access }) => access !== 'write')
      .map(({ name }) => name);
  }
}
