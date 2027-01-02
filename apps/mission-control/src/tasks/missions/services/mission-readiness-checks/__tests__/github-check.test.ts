import { describe, expect, it } from 'vitest';

import type { AgentGithubGrant } from '#src/agent-profiles/contracts/agent-github-grant.ts';
import {
  connectedGrant,
  GithubCheckScenario,
  lackingEpicPermissions,
} from '#src/tasks/missions/__tests__/support/github-check-scenario.ts';
import { ProposedMissionFixtures } from '#src/tasks/missions/__tests__/support/proposed-mission-fixtures.ts';

const { epic, mission, objective, ticket } = ProposedMissionFixtures;

describe('AgentGithubCheck', () => {
  it('passes an identity that can push to the epic’s repository', async () => {
    await expect(GithubCheckScenario.run(connectedGrant)).resolves.toEqual({
      status: 'pass',
      detail: null,
    });
  });

  it('fails an agent with no identity', async () => {
    await expect(
      GithubCheckScenario.run({ state: 'not_connected' }),
    ).resolves.toEqual({
      status: 'fail',
      detail: 'The agent has no GitHub identity.',
    });
  });

  it('fails a broken identity and says why', async () => {
    await expect(
      GithubCheckScenario.run({
        state: 'broken',
        reason: 'The installation is gone.',
      }),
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
      GithubCheckScenario.run(
        connectedGrant,
        mission({ objective: initiative }),
      ),
    ).resolves.toEqual({
      status: 'fail',
      detail: 'The agent’s GitHub App is not installed on acme/api, acme/web.',
    });
  });
});

describe('AgentGithubCheck permissions', () => {
  it.each(lackingEpicPermissions)(
    'fails a GitHub epic with $name',
    async ({ changes, lacking }) => {
      await expect(
        GithubCheckScenario.run(GithubCheckScenario.withPermissions(changes)),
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
        GithubCheckScenario.run(
          GithubCheckScenario.withPermissions({ [permission]: null }),
          GithubCheckScenario.initiative({ tickets: [ticket()] }),
        ),
      ).resolves.toEqual({
        status: 'fail',
        detail: `The agent’s GitHub App lacks ${lacking}.`,
      });
    },
  );

  it('names the missing permission before the missing repository', async () => {
    await expect(
      GithubCheckScenario.run(
        {
          ...GithubCheckScenario.withPermissions({ issues: null }),
          repositories: [],
        },
        GithubCheckScenario.initiative(),
      ),
    ).resolves.toEqual({
      status: 'fail',
      detail: 'The agent’s GitHub App lacks issues: write.',
    });
  });

  it('asks no organization projects access of a GitHub epic', async () => {
    await expect(
      GithubCheckScenario.run(
        GithubCheckScenario.withPermissions({ organizationProjects: null }),
      ),
    ).resolves.toEqual({ status: 'pass', detail: null });
  });

  it.each(['epic', 'initiative'] as const)(
    'asks neither issues nor organization projects of a Jira %s',
    async (level) => {
      await expect(
        GithubCheckScenario.run(
          GithubCheckScenario.withPermissions({
            issues: null,
            organizationProjects: null,
          }),
          GithubCheckScenario.jira(level, 'acme/app'),
        ),
      ).resolves.toEqual({ status: 'pass', detail: null });
    },
  );
});

describe('AgentGithubCheck initiative repositories', () => {
  it('checks an initiative with no tickets against its open epics’ repositories', async () => {
    const proposed = GithubCheckScenario.initiative({
      epics: [
        epic({ url: 'https://github.com/acme/web/issues/1' }),
        epic({ url: 'https://github.com/acme/old/issues/2', state: 'closed' }),
      ],
    });

    await expect(
      GithubCheckScenario.run(connectedGrant, proposed),
    ).resolves.toEqual({
      status: 'fail',
      detail: 'The agent’s GitHub App is not installed on acme/web.',
    });
    await expect(
      GithubCheckScenario.run(
        { ...connectedGrant, repositories: ['acme/web'] },
        proposed,
      ),
    ).resolves.toEqual({ status: 'pass', detail: null });
  });

  it('warns an initiative with no tickets or open epics that none is picked', async () => {
    const proposed = GithubCheckScenario.initiative({
      epics: [epic({ state: 'closed' })],
    });

    await expect(
      GithubCheckScenario.run(connectedGrant, proposed),
    ).resolves.toEqual({
      status: 'warn',
      detail: 'No repository is picked yet.',
    });
  });

  it('fails such an initiative when the App covers no repository', async () => {
    await expect(
      GithubCheckScenario.run(
        { ...connectedGrant, repositories: [] },
        GithubCheckScenario.initiative(),
      ),
    ).resolves.toEqual({
      status: 'fail',
      detail: 'The agent’s GitHub App covers no repository.',
    });
  });
});

describe('AgentGithubCheck over tickets in two covered repositories', () => {
  it.each([
    {
      name: 'warns with none picked',
      pickedRepository: undefined,
      row: { status: 'warn', detail: 'No repository is picked yet.' },
    },
    {
      name: 'passes with a covered one picked',
      pickedRepository: 'acme/web',
      row: { status: 'pass', detail: null },
    },
  ])(
    '$name for tickets in two covered repositories',
    async ({ pickedRepository, row }) => {
      const proposed = GithubCheckScenario.initiative({
        tickets: [
          ticket(),
          ticket({ url: 'https://github.com/acme/web/issues/2' }),
        ],
      });

      await expect(
        GithubCheckScenario.run(
          { ...connectedGrant, repositories: ['acme/app', 'acme/web'] },
          { ...proposed, pickedRepository },
        ),
      ).resolves.toEqual(row);
    },
  );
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
      GithubCheckScenario.withPermissions({ issues: 'read' }),
      'The agent’s GitHub App lacks issues: write.',
    ],
  ])('stops a chat for %s, saying what the row says', async (_, grant, why) => {
    await expect(GithubCheckScenario.finding(grant)).resolves.toEqual({
      status: 'fail',
      detail: why,
      chatBlocker: why,
    });
  });

  it('lets a warning through to a chat', async () => {
    const finding = await GithubCheckScenario.finding(
      connectedGrant,
      GithubCheckScenario.initiative(),
    );

    expect(finding.status).toBe('warn');
    expect(finding.chatBlocker).toBeUndefined();
  });
});

describe('AgentGithubCheck and the picked repository', () => {
  it.each(['epic', 'initiative'] as const)(
    'warns a Jira %s with none picked',
    async (level) => {
      await expect(
        GithubCheckScenario.run(
          connectedGrant,
          GithubCheckScenario.jira(level),
        ),
      ).resolves.toEqual({
        status: 'warn',
        detail: 'No repository is picked yet.',
      });
    },
  );

  it.each(['epic', 'initiative'] as const)(
    'fails a Jira %s with none picked when the App covers none',
    async (level) => {
      await expect(
        GithubCheckScenario.run(
          { ...connectedGrant, repositories: [] },
          GithubCheckScenario.jira(level),
        ),
      ).resolves.toEqual({
        status: 'fail',
        detail: 'The agent’s GitHub App covers no repository.',
      });
    },
  );
});

describe('AgentGithubCheck with a repository picked', () => {
  it('fails a picked repository the App does not cover', async () => {
    await expect(
      GithubCheckScenario.run(
        connectedGrant,
        GithubCheckScenario.jira('epic', 'ACME/web'),
      ),
    ).resolves.toEqual({
      status: 'fail',
      detail: 'The agent’s GitHub App is not installed on acme/web.',
    });
  });

  it('fails a picked repository the workspace cannot use, naming it', async () => {
    await expect(
      GithubCheckScenario.run(
        connectedGrant,
        GithubCheckScenario.jira('epic', 'acme/nowhere'),
      ),
    ).resolves.toEqual({
      status: 'fail',
      detail: 'Repository “acme/nowhere” is not available.',
    });
  });

  it('ignores the picked repository of an epic with its own', async () => {
    await expect(
      GithubCheckScenario.run(
        connectedGrant,
        mission({ pickedRepository: 'acme/nowhere' }),
      ),
    ).resolves.toEqual({ status: 'pass', detail: null });
  });
});
