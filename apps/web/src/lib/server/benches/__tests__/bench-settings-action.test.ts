import { isActionFailure } from '@sveltejs/kit';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { jsonTextSchema } from '#lib/api/mission-control-endpoint.ts';
import type { BenchSettings } from '#lib/api/benches/bench-settings-contracts.ts';
import {
  type BenchSettingsActionEvent,
  MissionControlBenchSettingsAction,
} from '#lib/server/benches/bench-settings-action.ts';

const studioMac: BenchSettings = {
  benchId: 'studio-mac',
  name: 'Studio Mac',
  pairerUserId: '10000000-0000-4000-8000-0000000000a0',
  personal: false,
  os: 'darwin',
  defaults: { watchList: ['herdr', 'claude'], samplingIntervalSeconds: 30 },
  overrides: { added: ['ollama'], removed: [], samplingIntervalSeconds: null },
  effective: {
    watchList: ['herdr', 'claude', 'ollama'],
    samplingIntervalSeconds: 30,
  },
};

/** One form post, with Mission Control listing `benches` and answering a change with the first of them. */
class Post {
  readonly sent: { url: string; method: string; body: unknown }[] = [];

  constructor(
    private readonly props: {
      fields: Record<string, string>;
      benches?: BenchSettings[];
      status?: number;
      code?: string;
    },
  ) {}

  get event(): BenchSettingsActionEvent {
    const form = new FormData();
    for (const [name, value] of Object.entries(this.props.fields)) {
      form.set(name, value);
    }
    return {
      request: new Request('http://localhost/?/change', {
        method: 'POST',
        body: form,
      }),
      fetch: async (input, init) => {
        const url = new URL(String(input));
        const method = init?.method ?? 'GET';
        const sentBody = jsonTextSchema.safeParse(init?.body);
        this.sent.push({
          url: url.pathname,
          method,
          body: sentBody.success ? sentBody.data : null,
        });
        if (this.props.status !== undefined && method === 'PUT') {
          return Response.json(
            { code: this.props.code ?? 'UNAVAILABLE' },
            { status: this.props.status },
          );
        }
        const benches = this.props.benches ?? [studioMac];
        return method === 'GET'
          ? Response.json({ benches })
          : Response.json(benches[0]);
      },
    };
  }
}

const action = new MissionControlBenchSettingsAction({
  apiBaseUrl: 'https://api.example.test',
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('MissionControlBenchSettingsAction change', () => {
  it('skips a default by putting the bench’s overrides with it removed', async () => {
    const post = new Post({
      fields: { benchId: 'studio-mac', intent: 'remove', name: 'claude' },
    });

    await expect(action.change(post.event)).resolves.toEqual({
      benches: { benchId: 'studio-mac', message: null },
    });
    expect(post.sent).toEqual([
      { url: '/api/benches/settings', method: 'GET', body: null },
      {
        url: '/api/benches/studio-mac/settings',
        method: 'PUT',
        body: {
          added: ['ollama'],
          removed: ['claude'],
          samplingIntervalSeconds: null,
        },
      },
    ]);
  });

  it('resets the watch list to the defaults', async () => {
    const post = new Post({
      fields: { benchId: 'studio-mac', intent: 'reset' },
    });

    await action.change(post.event);

    expect(post.sent[1]?.body).toEqual({
      added: [],
      removed: [],
      samplingIntervalSeconds: null,
    });
  });
});

describe('MissionControlBenchSettingsAction refusals', () => {
  it('refuses a form Mission Control would, without calling it', async () => {
    const post = new Post({
      fields: { benchId: 'studio-mac', intent: 'interval', seconds: '0' },
    });

    const result = await action.change(post.event);

    expect(isActionFailure(result)).toBe(true);
    expect(result).toMatchObject({
      status: 400,
      data: { benches: { benchId: null } },
    });
    expect(post.sent).toEqual([]);
  });

  it('says the bench is gone when the person has no such bench, without changing anything', async () => {
    const post = new Post({
      fields: { benchId: 'other-mac', intent: 'reset' },
    });

    const result = await action.change(post.event);

    expect(result).toMatchObject({
      status: 404,
      data: {
        benches: {
          benchId: 'other-mac',
          message: expect.stringContaining('gone'),
        },
      },
    });
    expect(post.sent.map(({ method }) => method)).toEqual(['GET']);
  });

  it('says to try again when Mission Control is down', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const post = new Post({
      fields: { benchId: 'studio-mac', intent: 'reset' },
      status: 503,
    });

    await expect(action.change(post.event)).resolves.toMatchObject({
      status: 503,
      data: {
        benches: {
          benchId: 'studio-mac',
          message: 'Mission Control didn’t save that. Try again.',
        },
      },
    });
  });
});

describe('MissionControlBenchSettingsAction personal', () => {
  it('marks the bench Personal', async () => {
    const post = new Post({
      fields: { benchId: 'studio-mac', personal: 'true' },
    });

    await expect(action.personal(post.event)).resolves.toEqual({
      benches: { benchId: 'studio-mac', message: null },
    });
    expect(post.sent).toEqual([
      {
        url: '/api/benches/studio-mac/personal',
        method: 'PUT',
        body: { personal: true },
      },
    ]);
  });

  it('refuses a switch position it can’t read, without calling Mission Control', async () => {
    const post = new Post({
      fields: { benchId: 'studio-mac', personal: 'yes' },
    });

    await expect(action.personal(post.event)).resolves.toMatchObject({
      status: 400,
      data: { benches: { benchId: null } },
    });
    expect(post.sent).toEqual([]);
  });

  it.each([
    [403, 'BENCH_PAIRER_ONLY', 'Only the person who paired this bench'],
    [409, 'BENCH_HAS_OTHERS_WORK', 'Others still have unfinished work here'],
    [409, 'NO_ACTIVE_WORKSPACE', 'No active workspace'],
    [401, 'SIGN_IN_REQUIRED', 'Sign in again'],
    [404, 'BENCH_NOT_FOUND', 'That bench is gone'],
  ])(
    'shows a %s %s refusal beside the switch',
    async (status, code, message) => {
      const post = new Post({
        fields: { benchId: 'studio-mac', personal: 'true' },
        status,
        code,
      });

      await expect(action.personal(post.event)).resolves.toMatchObject({
        status,
        data: {
          benches: {
            benchId: 'studio-mac',
            message: expect.stringContaining(message),
            setting: 'personal',
          },
        },
      });
    },
  );
});
