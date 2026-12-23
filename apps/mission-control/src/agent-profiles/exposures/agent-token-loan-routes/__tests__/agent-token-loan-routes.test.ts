import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';

import { AgentProfilesHarness } from '#src/agent-profiles/__tests__/support/agent-profiles-harness.ts';
import { ClaudeTokenRequests } from '#src/agent-profiles/__tests__/support/claude-tokens/claude-token-requests.ts';

const codeSchema = z.object({ code: z.string() });

describe('agent token loan routes', () => {
  let harness: AgentProfilesHarness;
  let requests: ClaudeTokenRequests;
  beforeEach(async () => {
    harness = await AgentProfilesHarness.start();
    requests = new ClaudeTokenRequests({ harness });
  });
  afterEach(async () => {
    await harness.stop();
  });

  it("replaces a profile's loans and announces each token touched", async () => {
    const agentProfileId = await harness.createdId('Scout');
    const first = await requests.addedId();
    const second = await requests.addedId();
    await requests.lend({
      agentProfileId,
      tokens: [{ claudeTokenId: first, pinned: false }],
    });
    harness.published.length = 0;

    const answer = await requests.lend({
      agentProfileId,
      tokens: [{ claudeTokenId: second, pinned: true }],
    });

    expect(answer.statusCode).toBe(200);
    expect((await requests.listed()).map((token) => token.lentTo)).toEqual([
      [],
      [{ agentProfileId, pinned: true }],
    ]);
    expect(harness.published).toEqual(
      [first, second].map((id) => ({
        type: 'claude-tokens.updated',
        audience: { kind: 'person', userId: harness.ownerId() },
        data: { id },
      })),
    );
  });
});

describe('which loans a profile may hold', () => {
  let harness: AgentProfilesHarness;
  let requests: ClaudeTokenRequests;
  beforeEach(async () => {
    harness = await AgentProfilesHarness.start();
    requests = new ClaudeTokenRequests({ harness });
  });
  afterEach(async () => {
    await harness.stop();
  });

  it('refuses a token listed twice', async () => {
    const agentProfileId = await harness.createdId('Scout');
    const first = await requests.addedId();

    const refused = await requests.lend({
      agentProfileId,
      tokens: [
        { claudeTokenId: first, pinned: false },
        { claudeTokenId: first, pinned: true },
      ],
    });

    expect(refused.statusCode).toBe(400);
    expect((await requests.listed()).map((token) => token.lentTo)).toEqual([
      [],
    ]);
  });

  it('refuses a second pin', async () => {
    const agentProfileId = await harness.createdId('Scout');
    const first = await requests.addedId();
    const second = await requests.addedId();

    const refused = await requests.lend({
      agentProfileId,
      tokens: [
        { claudeTokenId: first, pinned: true },
        { claudeTokenId: second, pinned: true },
      ],
    });

    expect(refused.statusCode).toBe(400);
    expect((await requests.listed()).map((token) => token.lentTo)).toEqual([
      [],
      [],
    ]);
  });
});

describe('whose tokens an agent may be lent', () => {
  let harness: AgentProfilesHarness;
  let requests: ClaudeTokenRequests;
  beforeEach(async () => {
    harness = await AgentProfilesHarness.start();
    requests = new ClaudeTokenRequests({ harness });
  });
  afterEach(async () => {
    await harness.stop();
  });

  it('will not let Grace lend a token of Ada’s to her own agent', async () => {
    const adas = await requests.addedId();
    const graces = await harness.request({
      method: 'POST',
      url: '/api/agent-profiles',
      payload: { name: 'Weaver' },
      cookie: harness.otherCookie,
    });
    const agentProfileId = z.object({ id: z.uuid() }).parse(graces.body).id;

    const refused = await requests.lend({
      agentProfileId,
      tokens: [{ claudeTokenId: adas, pinned: false }],
      cookie: harness.otherCookie,
    });

    expect(refused.statusCode).toBe(404);
    expect(codeSchema.parse(refused.body).code).toBe('CLAUDE_TOKEN_NOT_FOUND');
    expect((await requests.listed()).map((token) => token.lentTo)).toEqual([
      [],
    ]);
  });

  it('will not lend to another person’s agent', async () => {
    const agentProfileId = await harness.createdId('Scout');
    const graces = await requests.addedId(harness.otherCookie);

    const refused = await requests.lend({
      agentProfileId,
      tokens: [{ claudeTokenId: graces, pinned: false }],
      cookie: harness.otherCookie,
    });

    expect(refused.statusCode).toBe(404);
    expect(codeSchema.parse(refused.body).code).toBe('AGENT_PROFILE_NOT_FOUND');
  });

  it('refuses with no secret to seal with', async () => {
    await harness.stop();
    harness = await AgentProfilesHarness.start({ claudeTokenSecret: false });
    requests = new ClaudeTokenRequests({ harness });
    const agentProfileId = await harness.createdId('Scout');

    const refused = await requests.lend({ agentProfileId, tokens: [] });

    expect(refused.statusCode).toBe(503);
    expect(codeSchema.parse(refused.body).code).toBe(
      'CLAUDE_TOKENS_UNAVAILABLE',
    );
  });
});
