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
import { GithubCheckTargets } from '#src/tasks/missions/definitions/github-check-targets/github-check-targets.ts';
import type { WorkRepositories } from '#src/tasks/missions/services/work-repositories/work-repositories.ts';

const permissionList = new Intl.ListFormat('en-GB', { type: 'conjunction' });

const agentGithubCheckPropsSchema = z.object({
  grants: z.custom<AgentGithubGrants>(),
  repositories: z.custom<Pick<WorkRepositories, 'resolve'>>(),
});

/**
 * The agent's GitHub identity can push branches and open pull requests in the mission's
 * repository and in those the objective's work names. For GitHub work it can also write issues,
 * and organization projects for an initiative. Whatever fails it also stops a preparation chat.
 */
export class AgentGithubCheck implements ChatBlockingReadinessCheck {
  readonly id = 'github';
  readonly blocksChatWhenUnanswered = true;
  private readonly props: z.output<typeof agentGithubCheckPropsSchema>;

  constructor(props: z.input<typeof agentGithubCheckPropsSchema>) {
    this.props = agentGithubCheckPropsSchema.parse(props);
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
    const grant = await this.props.grants.of({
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

    const resolved = await this.props.repositories.resolve({
      workspaceId: mission.workspaceId,
      objective: mission.objective,
      picked: mission.pickedRepository,
    });
    if (resolved.kind === 'unavailable') {
      return {
        status: 'fail',
        detail: `Repository “${resolved.repository}” is not available.`,
      };
    }

    const covered = new Set(
      grant.repositories.map((repository) => repository.toLowerCase()),
    );
    const repository = resolved.kind === 'usable' ? resolved.repository : null;
    const targets = GithubCheckTargets.of({
      objective: mission.objective,
      repository,
    });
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

    if (repository === null) {
      return AgentGithubCheck.unpicked(covered.size);
    }
    return { status: 'pass', detail: null };
  }

  /** With no repository to check, a pick can still help only when the App covers one. */
  private static unpicked(coveredCount: number): MissionReadinessResult {
    return coveredCount === 0
      ? {
          status: 'fail',
          detail: 'The agent’s GitHub App covers no repository.',
        }
      : { status: 'warn', detail: 'No repository is picked yet.' };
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
