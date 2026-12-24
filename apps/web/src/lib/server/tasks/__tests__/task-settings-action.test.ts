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
      idle?: string;
      slots?: string;
      message?: string;
      /** What the page loaded for the bench, in minutes; `null` for a post that carries none. */
      loaded?: { time: string; silence: string; idle: string } | null;
    },
  ) {}

  run() {
    const form = new FormData();
    form.set('defaultBenchId', this.props.defaultBenchId);
    form.append('benchId', attic);
    form.append('taskTimeLimitMinutes', '45');
    form.append('chatSilenceLimitMinutes', '90');
    form.append('chatIdleTimeoutMinutes', this.props.idle ?? '10');
    form.append('maxSlots', this.props.slots ?? '');
    form.append('loaded:maxSlots', '');
    const loaded = this.props.loaded ?? {
      time: '30',
      silence: '60',
      idle: '15',
    };
    if (this.props.loaded !== null) {
      form.append('loaded:taskTimeLimitMinutes', loaded.time);
      form.append('loaded:chatSilenceLimitMinutes', loaded.silence);
      form.append('loaded:chatIdleTimeoutMinutes', loaded.idle);
    }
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
            {
              code: this.props.code ?? 'UNAVAILABLE',
              message: this.props.message,
            },
            { status: this.props.status },
          );
        }
        return Response.json({
          defaultBenchId: this.props.defaultBenchId || null,
          benches: [],
        });
      },
    });
  }
}

describe('MissionControlTaskSettingsAction.save', () => {
  it('puts the chosen bench as the default with each bench’s limits', async () => {
    const post = new Post({ defaultBenchId: attic });

    const reply = await post.run();

    expect(post.sent).toEqual([
      {
        method: 'PUT',
        path: '/api/tasks/settings',
        body: {
          defaultBenchId: attic,
          benches: [
            {
              benchId: attic,
              taskTimeLimitMinutes: 45,
              chatSilenceLimitMinutes: 90,
              chatIdleTimeoutMinutes: 10,
            },
          ],
        },
      },
    ]);
    expect(reply).toEqual({
      taskSettings: { defaultBenchId: attic, message: null },
    });
  });

  it('sends no bench when its limits are as loaded', async () => {
    const post = new Post({
      defaultBenchId: attic,
      loaded: { time: '45', silence: '90', idle: '10' },
    });

    await post.run();

    expect(post.sent[0]?.body).toEqual({ defaultBenchId: attic, benches: [] });
  });

  it('clears the default bench for None', async () => {
    const post = new Post({ defaultBenchId: '' });

    const reply = await post.run();

    expect(post.sent[0]?.body).toMatchObject({ defaultBenchId: null });
    expect(reply).toEqual({
      taskSettings: { defaultBenchId: null, message: null },
    });
  });

  it('refuses a post without the loaded limits, without calling Mission Control', async () => {
    const post = new Post({ defaultBenchId: attic, loaded: null });

    const reply = await post.run();

    expect(post.sent).toEqual([]);
    expect(reply).toMatchObject({
      status: 400,
      data: { taskSettings: { message: 'That isn’t a bench Dash can save.' } },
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
  it('refuses a limit out of range with a message, without calling Mission Control', async () => {
    const post = new Post({ defaultBenchId: attic, idle: '121' });

    const reply = await post.run();

    expect(post.sent).toEqual([]);
    expect(isActionFailure(reply)).toBe(true);
    expect(reply).toMatchObject({
      status: 400,
      data: {
        taskSettings: {
          message:
            'Task and silence limits take 5 to 480 minutes, and the idle timeout 1 to 120.',
        },
      },
    });
  });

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

describe('MissionControlTaskSettingsAction.save slot refusals', () => {
  it('shows Mission Control’s refusal of a bench’s slots against that bench', async () => {
    const post = new Post({
      defaultBenchId: attic,
      slots: '33',
      status: 400,
      code: 'FST_ERR_VALIDATION',
      message: 'body/benches/0/maxSlots Too big: expected number to be <=32',
    });

    const reply = await post.run();

    expect(post.sent[0]?.body).toMatchObject({ benches: [{ maxSlots: 33 }] });
    expect(reply).toMatchObject({
      status: 400,
      data: {
        taskSettings: {
          message: null,
          slotRefusals: { [attic]: 'Too big: expected number to be <=32' },
        },
      },
    });
  });

  it('refuses slots that are not a number against that bench, without calling Mission Control', async () => {
    const post = new Post({ defaultBenchId: attic, slots: '4e' });

    const reply = await post.run();

    expect(post.sent).toEqual([]);
    expect(reply).toMatchObject({
      status: 400,
      data: {
        taskSettings: {
          message: null,
          slotRefusals: { [attic]: 'Slots takes a number' },
        },
      },
    });
  });

  it('gives the generic refusal for a validation error that names no bench’s slots', async () => {
    const post = new Post({
      defaultBenchId: attic,
      status: 400,
      code: 'FST_ERR_VALIDATION',
      message: 'body/defaultBenchId Invalid UUID',
    });

    const reply = await post.run();

    expect(reply).toMatchObject({ status: 400 });
    expect(isActionFailure(reply) && reply.data).toStrictEqual({
      taskSettings: {
        defaultBenchId: attic,
        message: 'Mission Control didn’t save the task settings. Try again.',
      },
    });
  });
});
