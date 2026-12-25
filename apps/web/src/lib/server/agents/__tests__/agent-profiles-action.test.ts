import { afterEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { jsonTextSchema } from '#lib/api/mission-control-endpoint.ts';
import type { AgentProfile } from '#lib/api/agent-profiles/agent-profile-contracts.ts';
import {
  type ClaudeToken,
  claudeTokenSchema,
} from '#lib/api/claude-tokens/claude-token-contracts.ts';
import {
  type AgentProfileActionEvent,
  MissionControlAgentProfilesAction,
} from '#lib/server/agents/agent-profiles-action.ts';

const agentId = 'a0000000-0000-4000-8000-000000000001';

const reviewer: AgentProfile = {
  id: agentId,
  name: 'Reviewer',
  persona: '',
  personaEnabled: true,
  plugins: [],
  benches: [
    { benchId: 'studio', benchName: 'Studio Mac', isDefault: true },
    { benchId: 'mini', benchName: 'Mac mini', isDefault: false },
    { benchId: 'tower', benchName: 'Tower', isDefault: false },
  ],
  githubApp: null,
  archivedAt: null,
};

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

const postPropsSchema = z.object({
  fields: z.record(z.string(), z.string()),
  tokens: z.array(claudeTokenSchema).default([]),
  answer: z
    .custom<() => Response | Promise<Response>>(
      (value) => value instanceof Function,
    )
    .optional(),
});

/**
 * One form post, with Mission Control answering reads with the agent, or with `tokens` when they
 * are asked for, and changes with `answer`.
 */
class Post {
  readonly sent: { method: string; body: unknown }[] = [];

  private readonly props: z.output<typeof postPropsSchema>;

  constructor(props: z.input<typeof postPropsSchema>) {
    this.props = postPropsSchema.parse(props);
  }

  get event(): AgentProfileActionEvent {
    const form = new FormData();
    for (const [name, value] of Object.entries(this.props.fields)) {
      form.set(name, value);
    }
    return {
      params: { id: agentId },
      request: new Request('http://localhost/?/change', {
        method: 'POST',
        body: form,
      }),
      fetch: async (input, init) => {
        const method = init?.method ?? 'GET';
        const sentBody = jsonTextSchema.safeParse(init?.body);
        this.sent.push({
          method,
          body: sentBody.success ? sentBody.data : null,
        });
        const onTokens = String(input).endsWith('/claude-tokens');
        if (method === 'GET') {
          return Response.json(
            onTokens ? { tokens: this.props.tokens } : reviewer,
          );
        }
        return (
          this.props.answer?.() ??
          Response.json(onTokens ? { tokens: [] } : reviewer)
        );
      },
    };
  }

  static refused(props: {
    fields: Record<string, string>;
    status: number;
    code: string;
  }): Post {
    return new Post({
      fields: props.fields,
      answer: () =>
        Response.json({ code: props.code }, { status: props.status }),
    });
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
    const post = Post.refused({
      fields: { name: 'Reviewer' },
      status: 409,
      code: 'AGENT_PROFILE_NAME_TAKEN',
    });

    await expect(action.create(post.event)).resolves.toMatchObject({
      status: 409,
      data: {
        agent: {
          section: 'create',
          message: 'You already have an agent with that name.',
        },
      },
    });
  });

  it('gives the name and persona limits when the details are invalid', async () => {
    const post = Post.refused({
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
    const post = Post.refused({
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

describe('MissionControlAgentProfilesAction failures', () => {
  it('says to try again, as a bad gateway, when Mission Control can’t be reached', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const post = new Post({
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
    const post = new Post({
      fields: { archived: 'true' },
      answer: () => new Response('<html>', { status: 200 }),
    });

    await expect(action.archive(post.event)).resolves.toMatchObject({
      status: 502,
      data: { agent: { message: retry } },
    });
  });

  it('refuses a form it can’t read, without calling Mission Control', async () => {
    const post = new Post({ fields: { plugin: 'flight-rules@flight-rules' } });

    await expect(action.plugin(post.event)).resolves.toMatchObject({
      status: 400,
      data: { agent: { section: 'plugins' } },
    });
    expect(post.sent).toEqual([]);
  });
});

describe('MissionControlAgentProfilesAction bench', () => {
  it('says a default is needed when benches are assigned without one', async () => {
    const post = Post.refused({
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
    const post = new Post({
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
    const post = new Post({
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
    const post = new Post({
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
    const post = new Post({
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

  it('says the token is gone when Mission Control no longer has it', async () => {
    const post = new Post({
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
