import type { AgentGithubGrant } from '#src/agent-profiles/contracts/agent-github-grant.ts';
import type { GithubAppInstallationGrant } from '#src/agent-profiles/contracts/github-app-minting.ts';
import { ListedRepositories } from '#src/tasks/missions/__tests__/support/listed-repositories.ts';
import { ProposedMissionFixtures } from '#src/tasks/missions/__tests__/support/proposed-mission-fixtures.ts';
import type { MissionObjective } from '#src/tasks/missions/contracts/mission-objective.ts';
import { AgentGithubCheck } from '#src/tasks/missions/services/mission-readiness-checks/github-check.ts';
import { CheckedWorkRepositories } from '#src/tasks/missions/services/work-repositories/work-repositories.ts';

const { mission, objective } = ProposedMissionFixtures;

export const connectedGrant = {
  state: 'connected',
  permissions: {
    contents: 'write',
    pullRequests: 'write',
    issues: 'write',
    organizationProjects: 'write',
  },
  repositories: ['Acme/App'],
} satisfies AgentGithubGrant;

/** What a GitHub epic can lack, and how the row names it. */
export const lackingEpicPermissions = [
  {
    name: 'contents only readable',
    changes: { contents: 'read' },
    lacking: 'contents: write',
  },
  {
    name: 'no pull requests',
    changes: { pullRequests: null },
    lacking: 'pull_requests: write',
  },
  {
    name: 'issues only readable',
    changes: { issues: 'read' },
    lacking: 'issues: write',
  },
  {
    name: 'two missing',
    changes: { contents: null, pullRequests: 'read' },
    lacking: 'contents: write and pull_requests: write',
  },
  {
    name: 'three missing',
    changes: { contents: null, pullRequests: null, issues: null },
    lacking: 'contents: write, pull_requests: write and issues: write',
  },
] as const;

/** The check run against a given answer about the agent’s GitHub identity. */
export class GithubCheckScenario {
  /** The mission's row alone. */
  static async run(grant: AgentGithubGrant, proposed = mission()) {
    const { chatBlocker: _chat, ...row } = await GithubCheckScenario.finding(
      grant,
      proposed,
    );
    return row;
  }

  static finding(grant: AgentGithubGrant, proposed = mission()) {
    const grants = { of: async () => grant };
    return new AgentGithubCheck({
      grants,
      repositories: new CheckedWorkRepositories({
        grants,
        listed: ListedRepositories.of(['Acme/App', 'acme/web']),
      }),
    }).run(proposed);
  }

  static jira(level: 'epic' | 'initiative', pickedRepository?: string) {
    return mission({
      pickedRepository,
      objective: objective({
        provider: 'jira',
        level,
        url: 'https://acme.atlassian.net/browse/APP-1',
        tickets: [],
      }),
    });
  }

  static withPermissions(
    changes: Partial<GithubAppInstallationGrant['permissions']>,
  ) {
    return {
      ...connectedGrant,
      permissions: { ...connectedGrant.permissions, ...changes },
    } satisfies AgentGithubGrant;
  }

  static initiative(changes: Partial<MissionObjective> = {}) {
    return mission({
      objective: objective({
        level: 'initiative',
        url: 'https://github.com/orgs/acme/projects/4',
        tickets: [],
        ...changes,
      }),
    });
  }
}
