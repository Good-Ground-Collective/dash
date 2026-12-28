import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  agentGithubApp,
  AgentGithubAppClient,
  agentGithubAppKeyLine,
} from '#src/agent-profiles/__tests__/support/agent-github-app-client.ts';
import { StubGithubAppMinting } from '#src/agent-profiles/__tests__/support/stub-github-app-minting.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

describe('connecting an agent GitHub App', () => {
  let client: AgentGithubAppClient;
  beforeEach(async () => {
    client = await AgentGithubAppClient.start();
  });
  afterEach(async () => {
    await client.harness.stop();
  });

  it('connects a verified App and never answers with its key', async () => {
    client.harness.published.length = 0;
    const connected = await client.connect();
    const listed = await client.harness.request({
      method: 'GET',
      url: '/api/agent-profiles',
    });

    expect(connected.statusCode).toBe(200);
    expect(connected.body).toMatchObject({
      githubApp: {
        appId: '1234',
        slug: 'acme-agent',
        installationId: '42',
        botLogin: 'acme-agent[bot]',
        checkedAt: expect.any(String),
        broken: null,
      },
    });
    for (const answer of [connected, await client.read(), listed]) {
      expect(JSON.stringify(answer.body)).not.toContain(agentGithubAppKeyLine);
      expect(JSON.stringify(answer.body)).not.toContain(
        agentGithubApp.privateKey,
      );
    }
    expect(client.harness.published).toHaveLength(1);
  });

  it('accepts a key whose newlines were pasted as literal \\n', async () => {
    const answer = await client.connect({
      privateKey: agentGithubApp.privateKey.replaceAll('\n', String.raw`\n`),
    });

    expect(answer.statusCode).toBe(200);
    expect(client.harness.github.verified[0]?.privateKey).toBe(
      agentGithubApp.privateKey,
    );
  });

  it.each([
    { privateKey: `not a key ${agentGithubAppKeyLine}` },
    { appId: 'twelve' },
    { installationId: '42x' },
    { slug: 'Not A Slug' },
  ])('refuses %o without echoing the key', async (bad) => {
    const answer = await client.connect(bad);

    expect(answer.statusCode).toBe(400);
    expect(JSON.stringify(answer.body)).not.toContain(agentGithubAppKeyLine);
    expect(client.harness.github.verified).toEqual([]);
  });
});

describe('an agent GitHub App GitHub does not vouch for', () => {
  let client: AgentGithubAppClient;
  beforeEach(async () => {
    client = await AgentGithubAppClient.start();
  });
  afterEach(async () => {
    await client.harness.stop();
  });

  it('answers 422 with the missing permissions and stores nothing', async () => {
    client.harness.github.check = {
      ok: false,
      reason: 'missing_permissions',
      missing: [{ permission: 'contents', access: 'write' }],
    };

    const answer = await client.connect();

    expect(answer.statusCode).toBe(422);
    expect(answer.body).toMatchObject({
      code: 'GITHUB_APP_REJECTED',
      reason: 'missing_permissions',
      missing: [{ permission: 'contents', access: 'write' }],
    });
    expect(JSON.stringify(answer.body)).not.toContain(agentGithubAppKeyLine);
    await expect(client.githubApp()).resolves.toBeNull();
  });

  it('keeps the connected App when a replacement is rejected', async () => {
    await client.connect();
    client.harness.github.check = {
      ok: false,
      reason: 'key_mismatch',
      missing: [],
    };

    const answer = await client.connect({ appId: '999' });

    expect(answer.statusCode).toBe(422);
    await expect(client.githubApp()).resolves.toMatchObject({ appId: '1234' });
  });

  it('answers 502 and stores nothing when GitHub cannot be asked', async () => {
    client.harness.github.failure = StubGithubAppMinting.answering(500);

    const answer = await client.connect();

    expect(answer.statusCode).toBe(502);
    expect(answer.body).toMatchObject({ code: 'GITHUB_UNREACHABLE' });
    expect(JSON.stringify(answer.body)).not.toContain(agentGithubAppKeyLine);
    await expect(client.githubApp()).resolves.toBeNull();
  });
});

describe('a connected agent GitHub App', () => {
  let client: AgentGithubAppClient;
  beforeEach(async () => {
    client = await AgentGithubAppClient.start();
    await client.connect();
  });
  afterEach(async () => {
    await client.harness.stop();
  });

  it('is replaced by the next connection', async () => {
    await client.connect({ installationId: '43' });

    await expect(client.githubApp()).resolves.toMatchObject({
      installationId: '43',
    });
  });

  it('is disconnected', async () => {
    const answer = await client.harness.request({
      method: 'DELETE',
      url: client.url,
    });

    expect(answer.statusCode).toBe(200);
    expect(answer.body).toMatchObject({ githubApp: null });
    await expect(client.githubApp()).resolves.toBeNull();
  });

  it('reads as broken once GitHub refuses it', async () => {
    client.harness.github.failure = StubGithubAppMinting.answering(401);

    await expect(
      client.harness.installationTokens.mint({
        workspaceId: foundingWorkspaceId,
        agentProfileId: client.id,
      }),
    ).rejects.toThrow('GitHub answered 401');

    const connected = await client.githubApp();
    expect(connected?.broken?.reason).toContain('401');
  });
});

describe('agent GitHub App routes and other callers', () => {
  let client: AgentGithubAppClient;
  beforeEach(async () => {
    client = await AgentGithubAppClient.start();
  });
  afterEach(async () => {
    await client.harness.stop();
  });

  it('asks a caller without a session to sign in', async () => {
    const answer = await client.harness.request({
      method: 'PUT',
      url: client.url,
      payload: agentGithubApp,
      cookie: null,
    });

    expect(answer.statusCode).toBe(401);
  });

  it.each(['PUT', 'DELETE'] as const)(
    'answers %s from a member of another workspace as for no profile',
    async (method) => {
      const answer = await client.harness.request({
        method,
        url: client.url,
        cookie: await client.harness.outsiderCookie(),
        ...(method === 'PUT' && { payload: agentGithubApp }),
      });

      expect(answer).toMatchObject({
        statusCode: 404,
        body: { code: 'AGENT_PROFILE_NOT_FOUND' },
      });
      expect(client.harness.github.verified).toEqual([]);
    },
  );
});

describe('agent GitHub App routes and members of the workspace', () => {
  let client: AgentGithubAppClient;
  beforeEach(async () => {
    client = await AgentGithubAppClient.start();
  });
  afterEach(async () => {
    await client.harness.stop();
  });

  it.each(['PUT', 'DELETE'] as const)(
    'answers %s from a member without connections:manage with 403, changing nothing',
    async (method) => {
      await client.connect();
      client.harness.published.length = 0;
      client.harness.github.verified.length = 0;

      const answer = await client.harness.request({
        method,
        url: client.url,
        cookie: client.harness.otherCookie,
        ...(method === 'PUT' && {
          payload: { ...agentGithubApp, appId: '999' },
        }),
      });

      expect(answer).toMatchObject({
        statusCode: 403,
        body: { code: 'WORKSPACE_PERMISSION_DENIED' },
      });
      expect(client.harness.github.verified).toEqual([]);
      expect(client.harness.published).toEqual([]);
      await expect(client.githubApp()).resolves.toMatchObject({
        appId: '1234',
      });
    },
  );

  it.each(['PUT', 'DELETE'] as const)(
    'answers %s with 409 to a person who has left the workspace their session names',
    async (method) => {
      client.harness.leave('grace@example.com');

      const answer = await client.harness.request({
        method,
        url: client.url,
        cookie: client.harness.otherCookie,
        ...(method === 'PUT' && { payload: agentGithubApp }),
      });

      expect(answer).toMatchObject({
        statusCode: 409,
        body: { code: 'NO_ACTIVE_WORKSPACE' },
      });
      expect(client.harness.github.verified).toEqual([]);
    },
  );
});

describe('agent GitHub App routes without the app key secret', () => {
  let client: AgentGithubAppClient;
  beforeEach(async () => {
    client = await AgentGithubAppClient.start({ identities: false });
  });
  afterEach(async () => {
    await client.harness.stop();
  });

  it('answers 503 to a connection and reads no App', async () => {
    const answer = await client.connect();

    expect(answer.statusCode).toBe(503);
    expect(answer.body).toMatchObject({ code: 'AGENT_IDENTITY_UNAVAILABLE' });
    expect(JSON.stringify(answer.body)).not.toContain(agentGithubAppKeyLine);
    await expect(client.githubApp()).resolves.toBeNull();
    expect(client.harness.github.verified).toEqual([]);
  });

  it('answers 503 to a disconnect', async () => {
    const answer = await client.harness.request({
      method: 'DELETE',
      url: client.url,
    });

    expect(answer.statusCode).toBe(503);
    expect(answer.body).toMatchObject({ code: 'AGENT_IDENTITY_UNAVAILABLE' });
  });
});
