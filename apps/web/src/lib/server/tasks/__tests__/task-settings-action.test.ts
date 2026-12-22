import { isActionFailure } from '@sveltejs/kit';
import { describe, expect, it } from 'vitest';
import { jsonTextSchema } from '#lib/api/mission-control-endpoint.ts';
import { MissionControlTaskSettingsAction } from '#lib/server/tasks/task-settings-action.ts';

const attic = '30000000-0000-4000-8000-000000000002';

/** One form post, with Mission Control answering the save with `status`, and what was sent to it. */
class Post {
  readonly sent: { method: string; path: string; body: unknown }[] = [];

  constructor(
    private readonly props: {
      defaultBenchId: string;
      status?: number;
      code?: string;
    },
  ) {}

  run() {
    const form = new FormData();
    form.set('defaultBenchId', this.props.defaultBenchId);
    return new MissionControlTaskSettingsAction({
      apiBaseUrl: 'https://mc.example.test',
    }).save({
      request: new Request('http://localhost/?/save', {
        method: 'POST',
        body: form,
      }),
      fetch: async (input, init) => {
        const body = jsonTextSchema.safeParse(init?.body);
        this.sent.push({
          method: init?.method ?? 'GET',
          path: new URL(String(input)).pathname,
          body: body.success ? body.data : null,
        });
        if (this.props.status !== undefined) {
          return Response.json(
            { code: this.props.code ?? 'UNAVAILABLE' },
            { status: this.props.status },
          );
        }
        return Response.json({
          defaultBenchId: this.props.defaultBenchId || null,
        });
      },
    });
  }
}

describe('MissionControlTaskSettingsAction.save', () => {
  it('puts the chosen bench as the default', async () => {
    const post = new Post({ defaultBenchId: attic });

    const reply = await post.run();

    expect(post.sent).toEqual([
      {
        method: 'PUT',
        path: '/api/tasks/settings',
        body: { defaultBenchId: attic },
      },
    ]);
    expect(reply).toEqual({
      taskSettings: { defaultBenchId: attic, message: null },
    });
  });

  it('clears the default bench for None', async () => {
    const post = new Post({ defaultBenchId: '' });

    const reply = await post.run();

    expect(post.sent[0]?.body).toEqual({ defaultBenchId: null });
    expect(reply).toEqual({
      taskSettings: { defaultBenchId: null, message: null },
    });
  });

  it('refuses something that is not a bench id without calling Mission Control', async () => {
    const post = new Post({ defaultBenchId: 'not-a-bench' });

    const reply = await post.run();

    expect(post.sent).toEqual([]);
    expect(isActionFailure(reply)).toBe(true);
    expect(reply).toMatchObject({ status: 400 });
  });
});

describe('MissionControlTaskSettingsAction.save refusals', () => {
  it('says the bench is gone when it is not theirs', async () => {
    const post = new Post({
      defaultBenchId: attic,
      status: 404,
      code: 'BENCH_NOT_FOUND',
    });

    const reply = await post.run();

    expect(isActionFailure(reply)).toBe(true);
    expect(reply).toMatchObject({
      status: 404,
      data: {
        taskSettings: {
          defaultBenchId: attic,
          message:
            'That bench is gone, or isn’t yours. Reload to see the latest.',
        },
      },
    });
  });

  it('says to pair again when the bench is not paired for tasks', async () => {
    const post = new Post({
      defaultBenchId: attic,
      status: 422,
      code: 'TASK_BENCH_NOT_PAIRED',
    });

    const reply = await post.run();

    expect(isActionFailure(reply)).toBe(true);
    expect(reply).toMatchObject({
      status: 422,
      data: {
        taskSettings: {
          defaultBenchId: attic,
          message: 'Pair again to allow tasks',
        },
      },
    });
  });
});
