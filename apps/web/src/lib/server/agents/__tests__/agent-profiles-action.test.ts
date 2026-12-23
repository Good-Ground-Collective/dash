import { afterEach, describe, expect, it, vi } from 'vitest';
import { jsonTextSchema } from '#lib/api/mission-control-endpoint.ts';
import type { AgentProfile } from '#lib/api/agent-profiles/agent-profile-contracts.ts';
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

/** One form post, with Mission Control answering reads with the agent and changes with `answer`. */
class Post {
  readonly sent: { method: string; body: unknown }[] = [];

  constructor(
    private readonly props: {
      fields: Record<string, string>;
      answer?: () => Response | Promise<Response>;
    },
  ) {}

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
      fetch: async (_input, init) => {
        const method = init?.method ?? 'GET';
        const sentBody = jsonTextSchema.safeParse(init?.body);
        this.sent.push({
          method,
          body: sentBody.success ? sentBody.data : null,
        });
        if (method === 'GET') return Response.json(reviewer);
        return this.props.answer?.() ?? Response.json(reviewer);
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
