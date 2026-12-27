import { beforeEach, describe, expect, it } from 'vitest';

import { CredentialsRevokedError } from '#src/agent-profiles/errors.ts';
import { agentProfilePeople } from '#src/agent-profiles/__tests__/support/agent-profile-fixtures.ts';
import { AgentRunCredentialIssuerWorld } from '#src/agent-profiles/__tests__/support/run-credential-issuer/agent-run-credential-issuer-world.ts';
import { StubGithubAppMinting } from '#src/agent-profiles/__tests__/support/stub-github-app-minting.ts';
import { AesGcmTokenCipher } from '#src/connections/services/token-cipher/token-cipher.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const identityBroken = { statusCode: 409, code: 'AGENT_IDENTITY_BROKEN' };
const tokenUnavailable = { statusCode: 409, code: 'CLAUDE_TOKEN_UNAVAILABLE' };

let world: AgentRunCredentialIssuerWorld;

beforeEach(() => {
  world = new AgentRunCredentialIssuerWorld();
});

describe('StoredAgentRunCredentialIssuer', () => {
  it('gathers the installation token, Claude token, name, persona and plugins', async () => {
    const props = await world.claimedRun({});

    await expect(world.issuer.issue(props)).resolves.toEqual({
      github: {
        token: 'ghs_1',
        expiresAt: '2030-01-01T01:00:00Z',
        slug: 'acme-agent',
        botLogin: 'acme-agent[bot]',
      },
      claude: {
        tokenId: props.claudeTokenId,
        token: 'sk-ant-oat01-test-lent-value-CCCC',
      },
      name: expect.stringMatching(/^Agent /u),
      persona: 'Answer briefly.',
      plugins: ['flight-rules'],
    });
  });

  it('leaves out a persona that is turned off', async () => {
    const props = await world.claimedRun({ personaEnabled: false });

    const credential = await world.issuer.issue(props);

    expect(credential.persona).toBeNull();
  });

  it('has no GitHub token for an agent with no App', async () => {
    const props = await world.claimedRun({ identity: false });

    const credential = await world.issuer.issue(props);

    expect(credential.github).toBeNull();
  });
});

describe('StoredAgentRunCredentialIssuer refusals', () => {
  it('answers 503 for a stored App while agent identities are off', async () => {
    const props = await world.claimedRun({});
    const issuer = world.issuerWith({ appKeys: null });

    await expect(issuer.issue(props)).rejects.toMatchObject({
      statusCode: 503,
      code: 'AGENT_IDENTITY_UNAVAILABLE',
    });
  });

  it('issues for an agent someone else in the workspace created', async () => {
    const agentProfileId = await world.agent({
      ownerUserId: agentProfilePeople.grace,
    });
    const claudeTokenId = await world.claudeTokens.lend({
      agentId: agentProfileId,
    });

    await expect(
      world.issuer.issue({
        workspaceId: foundingWorkspaceId,
        agentProfileId,
        starterUserId: agentProfilePeople.ada,
        claudeTokenId,
        claimedAt: new Date(),
      }),
    ).resolves.toMatchObject({ claude: { tokenId: claudeTokenId } });
  });

  it('answers 404 for another workspace’s agent profile', async () => {
    const props = await world.claimedRun({});

    await expect(
      world.issuer.issue({ ...props, workspaceId: crypto.randomUUID() }),
    ).rejects.toMatchObject({
      statusCode: 404,
      code: 'AGENT_PROFILE_NOT_FOUND',
    });
  });

  it('answers 404 for an agent profile that is gone', async () => {
    const props = await world.claimedRun({});

    await expect(
      world.issuer.issue({ ...props, agentProfileId: crypto.randomUUID() }),
    ).rejects.toMatchObject({
      statusCode: 404,
      code: 'AGENT_PROFILE_NOT_FOUND',
    });
  });
});

describe('StoredAgentRunCredentialIssuer with a broken identity', () => {
  it.each([401, 404])(
    'refuses when GitHub answers %i, and keeps refusing',
    async (status) => {
      const props = await world.claimedRun({});
      world.github.failure = StubGithubAppMinting.answering(status);

      await expect(world.issuer.issue(props)).rejects.toMatchObject(
        identityBroken,
      );
      world.github.failure = null;
      await expect(world.issuer.issue(props)).rejects.toMatchObject(
        identityBroken,
      );
    },
  );

  it('refuses when the App key no longer opens', async () => {
    const props = await world.claimedRun({});
    const app = await world.apps.find(props);
    await world.apps.save({ ...app!, sealedPrivateKey: 'unreadable' });

    await expect(world.issuer.issue(props)).rejects.toMatchObject(
      identityBroken,
    );
  });

  it('refuses a suspended installation and marks the identity broken', async () => {
    const props = await world.claimedRun({});
    world.github.failure = StubGithubAppMinting.suspended();

    await expect(world.issuer.issue(props)).rejects.toMatchObject(
      identityBroken,
    );

    const app = await world.apps.find(props);
    expect(app?.brokenAt).not.toBeNull();
  });

  it.each([
    ['a rate limit', StubGithubAppMinting.rateLimited()],
    ['an outage', StubGithubAppMinting.answering(503)],
  ])(
    'answers %s as retryable and leaves the identity unbroken',
    async (_name, failure) => {
      const props = await world.claimedRun({});
      world.github.failure = failure;

      await expect(world.issuer.issue(props)).rejects.toMatchObject({
        statusCode: 502,
        code: 'GITHUB_UNREACHABLE',
        message: 'GitHub could not be reached. Try again.',
      });

      const app = await world.apps.find(props);
      expect(app?.brokenAt).toBeNull();
    },
  );
});

describe('StoredAgentRunCredentialIssuer with an unavailable Claude token', () => {
  const unbroken = { brokenAt: null };

  it('refuses a token the starter does not own, without marking it broken', async () => {
    const props = await world.claimedRun({});

    await expect(
      world.issuer.issue({ ...props, starterUserId: agentProfilePeople.grace }),
    ).rejects.toMatchObject(tokenUnavailable);
    await expect(
      world.claudeTokens.tokens.find({ id: props.claudeTokenId }),
    ).resolves.toMatchObject(unbroken);
  });

  it('refuses a starter who left the workspace, without marking the token broken', async () => {
    const props = await world.claimedRun({});
    world.workspaces.removeMember({
      userId: agentProfilePeople.ada,
      workspaceId: foundingWorkspaceId,
    });

    await expect(world.issuer.issue(props)).rejects.toMatchObject(
      tokenUnavailable,
    );
    await expect(
      world.claudeTokens.tokens.find({ id: props.claudeTokenId }),
    ).resolves.toMatchObject(unbroken);
  });

  it('refuses a broken token', async () => {
    const props = await world.claimedRun({});
    await world.claudeTokens.runReports.markBroken({
      claudeTokenId: props.claudeTokenId,
      reason: 'Refused',
      at: new Date(),
      claimedAt: props.claimedAt,
    });

    await expect(world.issuer.issue(props)).rejects.toMatchObject(
      tokenUnavailable,
    );
  });

  it('refuses a run whose token was removed', async () => {
    const props = await world.claimedRun({});

    await expect(
      world.issuer.issue({ ...props, claudeTokenId: null }),
    ).rejects.toMatchObject(tokenUnavailable);
  });

  it('marks a token that no longer opens as broken', async () => {
    const props = await world.claimedRun({});
    const rotated = world.issuerWith({
      cipher: new AesGcmTokenCipher({
        secret: 'another-secret-of-32-characters-long',
      }),
    });

    await expect(rotated.issue(props)).rejects.toMatchObject(tokenUnavailable);

    const token = await world.claudeTokens.tokens.find({
      id: props.claudeTokenId,
    });
    expect(token?.brokenAt).not.toBeNull();
  });
});

describe('StoredAgentRunCredentialIssuer with a token taken back', () => {
  it('refuses a run whose token its starter no longer lends the agent', async () => {
    const run = await world.claimedRun({});
    const claudeTokenId = await world.claudeTokens.hold();

    await expect(world.issuer.issue({ ...run, claudeTokenId })).rejects.toThrow(
      CredentialsRevokedError,
    );
  });
});
