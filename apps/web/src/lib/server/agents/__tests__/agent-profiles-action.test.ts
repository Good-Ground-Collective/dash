import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ClaudeToken } from '#lib/api/claude-tokens/claude-token-contracts.ts';
import { MissionControlAgentProfilesAction } from '#lib/server/agents/agent-profiles-action.ts';
import {
  AgentProfilePost,
  agentId,
} from '#lib/server/agents/__tests__/support/agent-profile-post.ts';

const workId = 'c0000000-0000-4000-8000-000000000001';
const spareId = 'c0000000-0000-4000-8000-000000000002';

/** A healthy token with no reading, lent to the agent when `pinned` is given. */
class HeldToken {
  static of(props: {
    id: string;
    pinned?: boolean;
    broken?: boolean;
  }): ClaudeToken {
    return {
      id: props.id,
      label: 'Work',
      lastFour: 'abcd',
      broken: props.broken ?? false,
      fiveHour: null,
      lastUsedAt: null,
      lentTo:
        props.pinned === undefined
          ? []
          : [{ agentProfileId: agentId, pinned: props.pinned }],
    };
  }
}

const action = new MissionControlAgentProfilesAction({
  apiBaseUrl: 'https://api.example.test',
});

const retry = 'Mission Control didn’t save that. Try again.';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('MissionControlAgentProfilesAction refusals', () => {
  it('says the name is taken where the agent was being created', async () => {
    const post = AgentProfilePost.refused({
      fields: { name: 'Reviewer' },
      status: 409,
      code: 'AGENT_PROFILE_NAME_TAKEN',
    });

    await expect(action.create(post.event)).resolves.toMatchObject({
      status: 409,
      data: {
        agent: {
          section: 'create',
          message: 'This workspace already has an agent with that name.',
        },
      },
    });
  });

  it('gives the name and persona limits when the details are invalid', async () => {
    const post = AgentProfilePost.refused({
      fields: { name: '', persona: '' },
      status: 400,
      code: 'FST_ERR_VALIDATION',
    });

    await expect(action.save(post.event)).resolves.toMatchObject({
      data: {
        agent: {
          message:
            'Dash can’t save that. Names take 1 to 100 characters and personas up to 8,000.',
        },
      },
    });
  });

  it('gives the plugin limit when a plugin change is invalid', async () => {
    const post = AgentProfilePost.refused({
      fields: { plugin: 'flight-rules@flight-rules', enabled: 'true' },
      status: 400,
      code: 'FST_ERR_VALIDATION',
    });

    await expect(action.plugin(post.event)).resolves.toMatchObject({
      status: 400,
      data: {
        agent: {
          section: 'plugins',
          message: 'Dash can’t save that. An agent takes at most 50 plugins.',
        },
      },
    });
  });
});

describe('MissionControlAgentProfilesAction workspace refusals', () => {
  it.each([
    ['BENCH_NOT_FOUND', 404, 'That bench is gone, or isn’t in this workspace.'],
    [
      'AGENT_PROFILE_NOT_FOUND',
      404,
      'That agent is gone, or isn’t in this workspace.',
    ],
    ['NO_ACTIVE_WORKSPACE', 409, 'No active workspace'],
  ])('words a %s refusal for this workspace', async (code, status, message) => {
    const post = AgentProfilePost.refused({
      fields: { name: 'Reviewer' },
      status,
      code,
    });

    await expect(action.create(post.event)).resolves.toMatchObject({
      status,
      data: { agent: { message } },
    });
  });
});

describe('MissionControlAgentProfilesAction failures', () => {
  it('says to try again, as a bad gateway, when Mission Control can’t be reached', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const post = new AgentProfilePost({
      fields: { archived: 'true' },
      answer: () => Promise.reject(new TypeError('fetch failed')),
    });

    await expect(action.archive(post.event)).resolves.toMatchObject({
      status: 502,
      data: { agent: { section: 'archive', message: retry } },
    });
  });

  it('answers a bad gateway when the refusal’s status isn’t an error status', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const post = new AgentProfilePost({
      fields: { archived: 'true' },
      answer: () => new Response('<html>', { status: 200 }),
    });

    await expect(action.archive(post.event)).resolves.toMatchObject({
      status: 502,
      data: { agent: { message: retry } },
    });
  });

  it('refuses a form it can’t read, without calling Mission Control', async () => {
    const post = new AgentProfilePost({
      fields: { plugin: 'flight-rules@flight-rules' },
    });

    await expect(action.plugin(post.event)).resolves.toMatchObject({
      status: 400,
      data: { agent: { section: 'plugins' } },
    });
    expect(post.sent).toEqual([]);
  });
});

describe('MissionControlAgentProfilesAction bench', () => {
  it('says a default is needed when benches are assigned without one', async () => {
    const post = AgentProfilePost.refused({
      fields: { benchId: 'mini' },
      status: 400,
      code: 'DEFAULT_BENCH_REQUIRED',
    });

    await expect(action.defaultBench(post.event)).resolves.toMatchObject({
      status: 400,
      data: {
        agent: {
          section: 'benches',
          message: 'An agent’s benches need a default among them.',
        },
      },
    });
  });

  it('passes the default to the first bench left when the default is removed', async () => {
    const post = new AgentProfilePost({
      fields: { benchId: 'studio', assigned: 'false' },
    });

    await action.bench(post.event);

    expect(post.sent[1]).toEqual({
      method: 'PUT',
      body: {
        benches: [{ benchId: 'mini' }, { benchId: 'tower' }],
        defaultBenchId: 'mini',
      },
    });
  });
});

const saved = { agent: { section: 'tokens', message: null } };

describe('MissionControlAgentProfilesAction pinToken', () => {
  it('refuses to pin a broken token, without changing the loans', async () => {
    const post = new AgentProfilePost({
      fields: { claudeTokenId: workId, pinned: 'true' },
      tokens: [HeldToken.of({ id: workId, pinned: false, broken: true })],
    });

    await expect(action.pinToken(post.event)).resolves.toMatchObject({
      status: 409,
      data: {
        agent: {
          section: 'tokens',
          message: 'A broken token can’t be pinned.',
        },
      },
    });
    expect(post.sent.map(({ method }) => method)).toEqual(['GET']);
  });

  it('moves the pin from the token that had it to the one chosen', async () => {
    const post = new AgentProfilePost({
      fields: { claudeTokenId: spareId, pinned: 'true' },
      tokens: [
        HeldToken.of({ id: workId, pinned: true }),
        HeldToken.of({ id: spareId, pinned: false }),
        HeldToken.of({ id: 'c0000000-0000-4000-8000-000000000003' }),
      ],
    });

    await expect(action.pinToken(post.event)).resolves.toEqual(saved);
    expect(post.sent[1]).toEqual({
      method: 'PUT',
      body: {
        tokens: [
          { claudeTokenId: workId, pinned: false },
          { claudeTokenId: spareId, pinned: true },
        ],
      },
    });
  });
});

describe('MissionControlAgentProfilesAction lendToken', () => {
  it('takes back the pinned token and keeps the other loans', async () => {
    const post = new AgentProfilePost({
      fields: { claudeTokenId: workId, lent: 'false' },
      tokens: [
        HeldToken.of({ id: workId, pinned: true }),
        HeldToken.of({ id: spareId, pinned: false }),
      ],
    });

    await expect(action.lendToken(post.event)).resolves.toEqual(saved);
    expect(post.sent[1]).toEqual({
      method: 'PUT',
      body: { tokens: [{ claudeTokenId: spareId, pinned: false }] },
    });
  });

  it('says only the creator’s agent can be lent a token when Mission Control finds none to lend to', async () => {
    const post = new AgentProfilePost({
      fields: { claudeTokenId: workId, lent: 'true' },
      tokens: [HeldToken.of({ id: workId })],
      answer: () =>
        Response.json({ code: 'AGENT_PROFILE_NOT_FOUND' }, { status: 404 }),
    });

    await expect(action.lendToken(post.event)).resolves.toMatchObject({
      status: 404,
      data: {
        agent: {
          section: 'tokens',
          message: 'Claude tokens can be lent only to an agent you created.',
        },
      },
    });
  });

  it('says the token is gone when Mission Control no longer has it', async () => {
    const post = new AgentProfilePost({
      fields: { claudeTokenId: workId, lent: 'true' },
      tokens: [HeldToken.of({ id: workId })],
      answer: () =>
        Response.json({ code: 'CLAUDE_TOKEN_NOT_FOUND' }, { status: 404 }),
    });

    await expect(action.lendToken(post.event)).resolves.toMatchObject({
      status: 404,
      data: {
        agent: {
          section: 'tokens',
          message: 'That token is gone, or isn’t yours.',
        },
      },
    });
  });
});
