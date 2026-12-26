import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';

import { AgentProfilesHarness } from '#src/agent-profiles/__tests__/support/agent-profiles-harness.ts';
import { fakeClaudeTokens } from '#src/agent-profiles/__tests__/support/claude-tokens/claude-token-fixtures.ts';
import {
  ClaudeTokenRequests,
  claudeTokensUrl as url,
} from '#src/agent-profiles/__tests__/support/claude-tokens/claude-token-requests.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const unknownId = '00000000-0000-4000-8000-00000000ffff';
const codeSchema = z.object({ code: z.string() });

describe('adding a Claude token', () => {
  let harness: AgentProfilesHarness;
  let requests: ClaudeTokenRequests;
  beforeEach(async () => {
    harness = await AgentProfilesHarness.start();
    requests = new ClaudeTokenRequests({ harness });
  });
  afterEach(async () => {
    await harness.stop();
  });

  it('adds a token and lists it without its value', async () => {
    const added = await requests.add();

    expect(added.statusCode).toBe(201);
    expect(await requests.listed()).toEqual([added.body]);
    expect(added.body).toMatchObject({
      label: 'Laptop',
      lastFour: 'AAAA',
      broken: false,
      brokenReason: null,
      fiveHour: null,
      lastUsedAt: null,
      lentTo: [],
    });
  });

  it('never answers with a token value or its sealed form', async () => {
    const id = await requests.addedId();
    const answers = [
      await harness.request({ method: 'GET', url }),
      ...(await Promise.all(
        ClaudeTokenRequests.writesTo(id)
          .slice(0, 2)
          .map((write) => harness.request(write)),
      )),
      await harness.request({ method: 'GET', url }),
    ];
    const bodies = JSON.stringify(answers);

    expect(answers.map(({ statusCode }) => statusCode)).toEqual([
      200, 200, 200, 200,
    ]);
    expect(bodies).not.toContain(fakeClaudeTokens.first);
    expect(bodies).not.toContain(fakeClaudeTokens.second);
    expect(bodies).not.toContain('sealed');
  });
});

describe('refusing a Claude token value', () => {
  let harness: AgentProfilesHarness;
  let requests: ClaudeTokenRequests;
  beforeEach(async () => {
    harness = await AgentProfilesHarness.start();
    requests = new ClaudeTokenRequests({ harness });
  });
  afterEach(async () => {
    await harness.stop();
  });

  it.each([
    '',
    ' '.repeat(24),
    'sk-ant-abcd',
    'sk-ant-oat01 test-value-with-a-space',
    'sk-ant-oat01-test-value-with-a-newline\n',
  ])('refuses the value %j without repeating it', async (token) => {
    const refused = await requests.add({ token });

    expect(refused.statusCode).toBe(400);
    expect(JSON.stringify(refused.body)).not.toContain('sk-ant');
    expect(await requests.listed()).toEqual([]);
  });

  it('refuses a too short replacement value and changes nothing', async () => {
    const id = await requests.addedId();
    const before = await requests.listed();
    harness.published.length = 0;

    const refused = await harness.request({
      method: 'PUT',
      url: `${url}/${id}/value`,
      payload: { token: 'sk-ant-abcd' },
    });

    expect(refused.statusCode).toBe(400);
    expect(JSON.stringify(refused.body)).not.toContain('sk-ant');
    expect(await requests.listed()).toEqual(before);
    expect(harness.published).toEqual([]);
  });
});

describe('a broken Claude token', () => {
  let harness: AgentProfilesHarness;
  let requests: ClaudeTokenRequests;
  beforeEach(async () => {
    harness = await AgentProfilesHarness.start();
    requests = new ClaudeTokenRequests({ harness });
  });
  afterEach(async () => {
    await harness.stop();
  });

  it('shows that a token broke and what its rate limit last read', async () => {
    const id = await requests.addedId();
    const at = new Date('2026-01-02T03:04:05.000Z');
    harness.tokens.record({
      id,
      changes: {
        brokenAt: at,
        brokenReason: 'refused',
        fiveHourUtilization: 0.5,
        rateLimitStatus: 'allowed_warning',
        observedAt: at,
      },
    });

    expect(await requests.listed()).toMatchObject([
      {
        broken: true,
        brokenReason: 'refused',
        fiveHour: {
          utilization: 0.5,
          resetsAt: null,
          status: 'allowed_warning',
          observedAt: at.toISOString(),
        },
      },
    ]);
  });

  it('is no longer broken once added again', async () => {
    const id = await requests.addedId();
    harness.tokens.record({
      id,
      changes: { brokenAt: new Date(), brokenReason: 'refused' },
    });

    const again = await harness.request({
      method: 'PUT',
      url: `${url}/${id}/value`,
      payload: { token: fakeClaudeTokens.second },
    });

    expect(again.body).toMatchObject({
      lastFour: 'BBBB',
      broken: false,
      brokenReason: null,
    });
  });
});

describe('renaming and removing a Claude token', () => {
  let harness: AgentProfilesHarness;
  let requests: ClaudeTokenRequests;
  beforeEach(async () => {
    harness = await AgentProfilesHarness.start();
    requests = new ClaudeTokenRequests({ harness });
  });
  afterEach(async () => {
    await harness.stop();
  });

  it('renames and removes a token, announcing every change to its owner', async () => {
    const id = await requests.addedId();
    const [rename, , remove] = ClaudeTokenRequests.writesTo(id);

    expect((await harness.request(rename)).body).toMatchObject({
      label: 'Desk',
    });
    expect((await harness.request(remove)).statusCode).toBe(204);
    expect(await requests.listed()).toEqual([]);
    expect(harness.published).toEqual(
      Array.from({ length: 3 }, () => ({
        type: 'claude-tokens.updated',
        audience: { kind: 'person', userId: harness.ownerId() },
        data: { id },
      })),
    );
  });
});

describe('the agents a Claude token names', () => {
  let harness: AgentProfilesHarness;
  let requests: ClaudeTokenRequests;
  beforeEach(async () => {
    harness = await AgentProfilesHarness.start();
    requests = new ClaudeTokenRequests({ harness });
  });
  afterEach(async () => {
    await harness.stop();
  });

  it('are those of the active workspace alone, however the token is read back', async () => {
    const id = await requests.addedId();
    const lentHere = async (name: string) => {
      const agentProfileId = await harness.createdId(name);
      await requests.lend({
        agentProfileId,
        tokens: [{ claudeTokenId: id, pinned: false }],
      });
      return [{ agentProfileId, pinned: false }];
    };
    const inShared = await lentHere('Scout');
    const second = await harness.secondWorkspaceId();
    await harness.switchOwnerTo(second);
    const inSecond = await lentHere('Ranger');

    expect(await requests.listed()).toMatchObject([{ lentTo: inSecond }]);
    for (const write of ClaudeTokenRequests.writesTo(id).slice(0, 2)) {
      expect((await harness.request(write)).body).toMatchObject({
        lentTo: inSecond,
      });
    }

    await harness.switchOwnerTo(foundingWorkspaceId);
    expect(await requests.listed()).toMatchObject([{ lentTo: inShared }]);
  });
});

describe('who may use the Claude token routes', () => {
  let harness: AgentProfilesHarness;
  let requests: ClaudeTokenRequests;
  beforeEach(async () => {
    harness = await AgentProfilesHarness.start();
    requests = new ClaudeTokenRequests({ harness });
  });
  afterEach(async () => {
    await harness.stop();
  });

  it("answers another person's token as one that does not exist", async () => {
    const id = await requests.addedId();

    for (const write of [
      ...ClaudeTokenRequests.writesTo(id),
      ...ClaudeTokenRequests.writesTo(unknownId),
    ]) {
      const cookie = harness.otherCookie;
      const answer = await harness.request({ ...write, cookie });

      expect(answer.statusCode).toBe(404);
      expect(codeSchema.parse(answer.body).code).toBe('CLAUDE_TOKEN_NOT_FOUND');
    }
    expect(await requests.listed(harness.otherCookie)).toEqual([]);
    expect(await requests.listed()).toMatchObject([{ id, label: 'Laptop' }]);
  });

  it('needs a signed-in person', async () => {
    const answer = await harness.request({
      method: 'GET',
      url,
      cookie: null,
    });

    expect(answer.statusCode).toBe(401);
  });

  it('refuses every write, and still lists, with no secret to seal with', async () => {
    await harness.stop();
    harness = await AgentProfilesHarness.start({ claudeTokenSecret: false });
    requests = new ClaudeTokenRequests({ harness });
    const writes = [
      {
        method: 'POST',
        url,
        payload: { label: 'Laptop', token: fakeClaudeTokens.first },
      },
      ...ClaudeTokenRequests.writesTo(unknownId),
    ] as const;

    for (const write of writes) {
      const answer = await harness.request(write);

      expect(answer.statusCode).toBe(503);
      expect(codeSchema.parse(answer.body).code).toBe(
        'CLAUDE_TOKENS_UNAVAILABLE',
      );
    }
    expect(await requests.listed()).toEqual([]);
    expect(harness.published).toEqual([]);
  });
});
