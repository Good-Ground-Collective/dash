import { beforeEach, describe, expect, it } from 'vitest';

import { AgentRunCredentialsWorld } from '#src/agent-profiles/__tests__/support/run-credentials/agent-run-credentials-world.ts';
import { StubGithubAppMinting } from '#src/agent-profiles/__tests__/support/stub-github-app-minting.ts';
import { AesGcmTokenCipher } from '#src/connections/services/token-cipher/token-cipher.ts';

const identityBroken = { statusCode: 409, code: 'AGENT_IDENTITY_BROKEN' };
const tokenUnavailable = { statusCode: 409, code: 'CLAUDE_TOKEN_UNAVAILABLE' };

let world: AgentRunCredentialsWorld;

beforeEach(() => {
  world = new AgentRunCredentialsWorld();
});

describe('StoredAgentRunCredentials', () => {
  it('gathers the installation token, Claude token, persona and plugins', async () => {
    const props = await world.claimedRun({});

    await expect(world.credentials.issue(props)).resolves.toEqual({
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
      persona: 'Answer briefly.',
      plugins: ['flight-rules'],
    });
  });

  it('leaves out a persona that is turned off', async () => {
    const props = await world.claimedRun({ personaEnabled: false });

    const credential = await world.credentials.issue(props);

    expect(credential.persona).toBeNull();
  });

  it('has no GitHub token for an agent with no App', async () => {
    const props = await world.claimedRun({ identity: false });

    const credential = await world.credentials.issue(props);

    expect(credential.github).toBeNull();
  });
});

describe('StoredAgentRunCredentials with a broken identity', () => {
  it.each([401, 404])(
    'refuses when GitHub answers %i, and keeps refusing',
    async (status) => {
      const props = await world.claimedRun({});
      world.github.failure = StubGithubAppMinting.answering(status);

      await expect(world.credentials.issue(props)).rejects.toMatchObject(
        identityBroken,
      );
      world.github.failure = null;
      await expect(world.credentials.issue(props)).rejects.toMatchObject(
        identityBroken,
      );
    },
  );

  it('refuses when the App key no longer opens', async () => {
    const props = await world.claimedRun({});
    const app = await world.apps.find(props);
    await world.apps.save({ ...app!, sealedPrivateKey: 'unreadable' });

    await expect(world.credentials.issue(props)).rejects.toMatchObject(
      identityBroken,
    );
  });

  it('refuses a suspended installation and marks the identity broken', async () => {
    const props = await world.claimedRun({});
    world.github.failure = StubGithubAppMinting.suspended();

    await expect(world.credentials.issue(props)).rejects.toMatchObject(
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

      await expect(world.credentials.issue(props)).rejects.toMatchObject({
        statusCode: 502,
        code: 'GITHUB_UNREACHABLE',
      });

      const app = await world.apps.find(props);
      expect(app?.brokenAt).toBeNull();
    },
  );
});

describe('StoredAgentRunCredentials with an unavailable Claude token', () => {
  it('refuses a broken token', async () => {
    const props = await world.claimedRun({});
    await world.claudeTokens.runReports.markBroken({
      claudeTokenId: props.claudeTokenId,
      reason: 'Refused',
      at: new Date(),
      claimedAt: props.claimedAt,
    });

    await expect(world.credentials.issue(props)).rejects.toMatchObject(
      tokenUnavailable,
    );
  });

  it('refuses a run whose token was removed', async () => {
    const props = await world.claimedRun({});

    await expect(
      world.credentials.issue({ ...props, claudeTokenId: null }),
    ).rejects.toMatchObject(tokenUnavailable);
  });

  it('marks a token that no longer opens as broken', async () => {
    const props = await world.claimedRun({});
    const rotated = world.credentialsWith(
      new AesGcmTokenCipher({ secret: 'another-secret-of-32-characters-long' }),
    );

    await expect(rotated.issue(props)).rejects.toMatchObject(tokenUnavailable);

    const token = await world.claudeTokens.tokens.find({
      id: props.claudeTokenId,
    });
    expect(token?.brokenAt).not.toBeNull();
  });
});
