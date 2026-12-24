import { describe, expect, it } from 'vitest';

import type { AgentGithubGrant } from '#src/agent-profiles/services/agent-github-grants/agent-github-grants.ts';
import { ProposedMissionFixtures } from '#src/tasks/missions/__tests__/support/proposed-mission-fixtures.ts';
import { AgentGithubCheck } from '#src/tasks/missions/services/mission-readiness-checks/github-check.ts';

const { mission, objective, ticket } = ProposedMissionFixtures;

const connected = {
  state: 'connected',
  permissions: { contents: 'write', pullRequests: 'write' },
  repositories: ['Acme/App'],
} satisfies AgentGithubGrant;

describe('AgentGithubCheck', () => {
  const run = (grant: AgentGithubGrant, proposed = mission()) =>
    new AgentGithubCheck({ grants: { of: async () => grant } }).run(proposed);

  it('passes an identity that can push to the epic’s repository', async () => {
    await expect(run(connected)).resolves.toEqual({
      status: 'pass',
      detail: null,
    });
  });

  it('fails an agent with no identity', async () => {
    await expect(run({ state: 'not_connected' })).resolves.toEqual({
      status: 'fail',
      detail: 'The agent has no GitHub identity.',
    });
  });

  it('fails a broken identity and says why', async () => {
    await expect(
      run({ state: 'broken', reason: 'The installation is gone.' }),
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
      run(connected, mission({ objective: initiative })),
    ).resolves.toEqual({
      status: 'fail',
      detail: 'The agent’s GitHub App is not installed on acme/api, acme/web.',
    });
  });

  it.each([
    [{ contents: 'read', pullRequests: 'write' }, 'contents: write'],
    [{ contents: 'write', pullRequests: null }, 'pull_requests: write'],
    [
      { contents: null, pullRequests: 'read' },
      'contents: write and pull_requests: write',
    ],
  ] as const)('fails permissions %o', async (permissions, lacking) => {
    await expect(run({ ...connected, permissions })).resolves.toEqual({
      status: 'fail',
      detail: `The agent’s GitHub App lacks ${lacking}.`,
    });
  });
});
