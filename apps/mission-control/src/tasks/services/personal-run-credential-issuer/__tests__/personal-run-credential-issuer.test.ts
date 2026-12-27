import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AgentRunCredentialIssuerWorld } from '#src/agent-profiles/__tests__/support/run-credential-issuer/agent-run-credential-issuer-world.ts';
import { agentProfilePeople } from '#src/agent-profiles/__tests__/support/agent-profile-fixtures.ts';
import { GithubUnreachableError } from '#src/agent-profiles/errors.ts';
import { StarterGithub } from '#src/tasks/__tests__/support/run-credential-release/starter-github.ts';
import { LinkedPersonalRunCredentialIssuer } from '#src/tasks/services/personal-run-credential-issuer/personal-run-credential-issuer.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const { ada, grace } = agentProfilePeople;
const minute = 60_000;

let world: AgentRunCredentialIssuerWorld;
let github: StarterGithub;
let issuer: LinkedPersonalRunCredentialIssuer;
let run: Parameters<LinkedPersonalRunCredentialIssuer['issue']>[0];

beforeEach(async () => {
  vi.useFakeTimers({
    toFake: ['Date'],
    now: new Date('2026-11-26T12:00:00Z'),
  });
  world = new AgentRunCredentialIssuerWorld();
  github = new StarterGithub();
  issuer = new LinkedPersonalRunCredentialIssuer({
    claudeTokens: world.runClaudeTokens(),
    ownedGithub: github.connections,
  });
  run = {
    workspaceId: foundingWorkspaceId,
    starterUserId: ada,
    claudeTokenId: await world.claudeTokens.hold(),
    claimedAt: new Date(),
  };
});

afterEach(() => {
  vi.useRealTimers();
});

describe('LinkedPersonalRunCredentialIssuer', () => {
  it('issues the starter’s Claude token and GitHub user token', async () => {
    await github.link({ userId: ada, lifetimeMs: 60 * minute });

    await expect(issuer.issue(run)).resolves.toEqual({
      claude: {
        tokenId: run.claudeTokenId,
        token: 'sk-ant-oat01-test-owned-value-DDDD',
      },
      github: {
        token: 'access-1',
        expiresAt: '2026-11-26T13:00:00.000Z',
        login: 'octocat',
      },
    });
  });

  it('refreshes early and answers the new token', async () => {
    await github.link({ userId: ada, lifetimeMs: 14 * minute });

    await expect(issuer.issue(run)).resolves.toMatchObject({
      github: { token: 'access-2' },
    });
    expect(github.flow.refreshed).toEqual(['refresh-1']);
  });

  it('gives a token with no expiry an hour', async () => {
    await github.link({ userId: ada, lifetimeMs: null });

    await expect(issuer.issue(run)).resolves.toMatchObject({
      github: { expiresAt: '2026-11-26T13:00:00.000Z' },
    });
  });

  it('goes on without GitHub when nothing is linked', async () => {
    await expect(issuer.issue(run)).resolves.toMatchObject({
      github: null,
    });
  });

  it('goes on without GitHub when the starter must authorize again', async () => {
    await github.link({ userId: ada, lifetimeMs: 10 * minute });
    github.flow.refusesRefresh = true;

    await expect(issuer.issue(run)).resolves.toMatchObject({
      github: null,
    });
  });

  it('goes on without GitHub when it is not configured', async () => {
    await github.link({ userId: ada, lifetimeMs: 60 * minute });
    github.configured = false;

    await expect(issuer.issue(run)).resolves.toMatchObject({
      github: null,
    });
  });
});

describe('LinkedPersonalRunCredentialIssuer refusals', () => {
  it('reports a GitHub HTTP failure as unreachable', async () => {
    await github.link({ userId: ada, lifetimeMs: 10 * minute });
    vi.spyOn(github.flow, 'refreshGrant').mockRejectedValue(
      Object.assign(new Error('Server Error'), { status: 503 }),
    );

    await expect(issuer.issue(run)).rejects.toThrow(GithubUnreachableError);
  });

  it('passes a failure with no HTTP status through', async () => {
    await github.link({ userId: ada, lifetimeMs: 10 * minute });
    const failure = new TypeError('Unexpected');
    vi.spyOn(github.flow, 'refreshGrant').mockRejectedValue(failure);

    await expect(issuer.issue(run)).rejects.toBe(failure);
  });

  it('refuses a Claude token that is not the starter’s', async () => {
    await expect(
      issuer.issue({ ...run, starterUserId: grace }),
    ).rejects.toMatchObject({ code: 'CLAUDE_TOKEN_UNAVAILABLE' });
  });
});
