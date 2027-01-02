import { describe, expect, it } from 'vitest';

import type { AgentGithubGrant } from '#src/agent-profiles/contracts/agent-github-grant.ts';
import type { GithubAppInstallationGrant } from '#src/agent-profiles/contracts/github-app-minting.ts';
import { ProposedMissionFixtures } from '#src/tasks/missions/__tests__/support/proposed-mission-fixtures.ts';
import type { MissionObjective } from '#src/tasks/missions/contracts/mission-objective.ts';
import { AgentGithubCheck } from '#src/tasks/missions/services/mission-readiness-checks/github-check.ts';

const { epic, mission, objective, ticket } = ProposedMissionFixtures;

const connected = {
  state: 'connected',
  permissions: {
    contents: 'write',
    pullRequests: 'write',
    issues: 'write',
    organizationProjects: 'write',
  },
  repositories: ['Acme/App'],
} satisfies AgentGithubGrant;

/** The check run against a given answer about the agent’s GitHub identity. */
class Scenario {
  /** The mission's row alone. */
  static async run(grant: AgentGithubGrant, proposed = mission()) {
    const { chatBlocker: _chat, ...row } = await Scenario.finding(
      grant,
      proposed,
    );
    return row;
  }

  static finding(grant: AgentGithubGrant, proposed = mission()) {
    return new AgentGithubCheck({ grants: { of: async () => grant } }).run(
      proposed,
    );
  }

  static withPermissions(
    changes: Partial<GithubAppInstallationGrant['permissions']>,
  ) {
    return {
      ...connected,
      permissions: { ...connected.permissions, ...changes },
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

describe('AgentGithubCheck', () => {
  it('passes an identity that can push to the epic’s repository', async () => {
    await expect(Scenario.run(connected)).resolves.toEqual({
      status: 'pass',
      detail: null,
    });
  });

  it('fails an agent with no identity', async () => {
    await expect(Scenario.run({ state: 'not_connected' })).resolves.toEqual({
      status: 'fail',
      detail: 'The agent has no GitHub identity.',
    });
  });

  it('fails a broken identity and says why', async () => {
    await expect(
      Scenario.run({ state: 'broken', reason: 'The installation is gone.' }),
    ).resolves.toEqual({
      status: 'fail',
      detail:
        'The agent’s GitHub identity is broken. The installation is gone.',
    });
  });

  it('fails each repository of an initiative’s tickets outside the installation', async () => {
    const initiative = objective({
      level: 'initiative',
      url: 'https://github.com/orgs/acme/projects/4',
      tickets: [
        ticket(),
        ticket({ url: 'https://github.com/acme/web/issues/2' }),
        ticket({ url: 'https://github.com/acme/api/issues/3' }),
        ticket({ url: 'https://github.com/acme/api/issues/4' }),
      ],
    });

    await expect(
      Scenario.run(connected, mission({ objective: initiative })),
    ).resolves.toEqual({
      status: 'fail',
      detail: 'The agent’s GitHub App is not installed on acme/api, acme/web.',
    });
  });
});

describe('AgentGithubCheck permissions', () => {
  it.each([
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
  ] as const)(
    'fails a GitHub epic with $name',
    async ({ changes, lacking }) => {
      await expect(
        Scenario.run(Scenario.withPermissions(changes)),
      ).resolves.toEqual({
        status: 'fail',
        detail: `The agent’s GitHub App lacks ${lacking}.`,
      });
    },
  );
});

describe('AgentGithubCheck tracker permissions', () => {
  it.each([
    ['issues', 'issues: write'],
    ['organizationProjects', 'organization_projects: write'],
  ] as const)(
    'fails a GitHub initiative without %s',
    async (permission, lacking) => {
      await expect(
        Scenario.run(
          Scenario.withPermissions({ [permission]: null }),
          Scenario.initiative({ tickets: [ticket()] }),
        ),
      ).resolves.toEqual({
        status: 'fail',
        detail: `The agent’s GitHub App lacks ${lacking}.`,
      });
    },
  );

  it('names the missing permission before the missing repository', async () => {
    await expect(
      Scenario.run(
        { ...Scenario.withPermissions({ issues: null }), repositories: [] },
        Scenario.initiative(),
      ),
    ).resolves.toEqual({
      status: 'fail',
      detail: 'The agent’s GitHub App lacks issues: write.',
    });
  });

  it('asks no organization projects access of a GitHub epic', async () => {
    await expect(
      Scenario.run(Scenario.withPermissions({ organizationProjects: null })),
    ).resolves.toEqual({ status: 'pass', detail: null });
  });

  it.each(['epic', 'initiative'] as const)(
    'asks neither issues nor organization projects of a Jira %s',
    async (level) => {
      const jira = objective({
        provider: 'jira',
        level,
        url: 'https://acme.atlassian.net/browse/APP-1',
        tickets: [],
      });

      await expect(
        Scenario.run(
          Scenario.withPermissions({
            issues: null,
            organizationProjects: null,
          }),
          mission({ objective: jira }),
        ),
      ).resolves.toEqual({ status: 'pass', detail: null });
    },
  );
});

describe('AgentGithubCheck initiative repositories', () => {
  it('checks an initiative with no tickets against its open epics’ repositories', async () => {
    const proposed = Scenario.initiative({
      epics: [
        epic({ url: 'https://github.com/acme/web/issues/1' }),
        epic({ url: 'https://github.com/acme/old/issues/2', state: 'closed' }),
      ],
    });

    await expect(Scenario.run(connected, proposed)).resolves.toEqual({
      status: 'fail',
      detail: 'The agent’s GitHub App is not installed on acme/web.',
    });
    await expect(
      Scenario.run({ ...connected, repositories: ['acme/web'] }, proposed),
    ).resolves.toEqual({ status: 'pass', detail: null });
  });

  it('checks the open epics of an initiative that also has tickets', async () => {
    const proposed = Scenario.initiative({
      tickets: [ticket()],
      epics: [epic({ url: 'https://github.com/acme/web/issues/1' })],
    });

    await expect(Scenario.run(connected, proposed)).resolves.toEqual({
      status: 'fail',
      detail: 'The agent’s GitHub App is not installed on acme/web.',
    });
  });

  it('ignores the repository of an initiative’s closed ticket', async () => {
    const proposed = Scenario.initiative({
      tickets: [
        ticket(),
        ticket({
          url: 'https://github.com/acme/old/issues/2',
          state: 'closed',
        }),
      ],
    });

    await expect(Scenario.run(connected, proposed)).resolves.toEqual({
      status: 'pass',
      detail: null,
    });
  });

  it('warns that an initiative with no tickets or open epics names no repository', async () => {
    const proposed = Scenario.initiative({
      epics: [epic({ state: 'closed' })],
    });

    await expect(Scenario.run(connected, proposed)).resolves.toEqual({
      status: 'warn',
      detail: 'No repository is named yet.',
    });
  });

  it('fails such an initiative when the App covers no repository', async () => {
    await expect(
      Scenario.run({ ...connected, repositories: [] }, Scenario.initiative()),
    ).resolves.toEqual({
      status: 'fail',
      detail: 'The agent’s GitHub App covers no repository.',
    });
  });
});

describe('AgentGithubCheck and a preparation chat', () => {
  it.each<[string, AgentGithubGrant, string]>([
    [
      'no identity',
      { state: 'not_connected' },
      'The agent has no GitHub identity.',
    ],
    [
      'no issues access',
      Scenario.withPermissions({ issues: 'read' }),
      'The agent’s GitHub App lacks issues: write.',
    ],
  ])('stops a chat for %s, saying what the row says', async (_, grant, why) => {
    await expect(Scenario.finding(grant)).resolves.toEqual({
      status: 'fail',
      detail: why,
      chatBlocker: why,
    });
  });

  it('lets a warning through to a chat', async () => {
    const finding = await Scenario.finding(connected, Scenario.initiative());

    expect(finding.status).toBe('warn');
    expect(finding.chatBlocker).toBeUndefined();
  });
});
