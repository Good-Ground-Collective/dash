import { afterEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import {
  MissionControlMissionRunActions,
  type MissionRunActionEvent,
} from '#lib/server/objectives/mission-run-actions.ts';

const postPropsSchema = z.object({
  fields: z.record(z.string(), z.string()).default({ taskId: 'task-1' }),
  refusal: z
    .object({ status: z.number().int(), code: z.string().min(1) })
    .optional(),
});

/** One control posted from an objective's page, with Mission Control taking or refusing it. */
class Post {
  readonly sent: string[] = [];
  private readonly fields: Record<string, string>;
  private readonly refusal: { status: number; code: string } | undefined;

  constructor(props: z.input<typeof postPropsSchema> = {}) {
    const valid = postPropsSchema.parse(props);
    this.fields = valid.fields;
    this.refusal = valid.refusal;
  }

  get event(): MissionRunActionEvent {
    return {
      params: { id: 'E_passkeys' },
      request: new Request('https://dash.example.test/objectives/E_passkeys', {
        method: 'POST',
        body: new URLSearchParams(this.fields),
      }),
      fetch: async (input, init) => {
        const { pathname } = new URL(String(input));
        this.sent.push(`${init?.method ?? 'GET'} ${pathname}`);
        if (this.refusal !== undefined) {
          return Response.json(
            { code: this.refusal.code },
            { status: this.refusal.status },
          );
        }
        return pathname.endsWith('/mission/stop')
          ? Response.json(
              {
                stop: { id: 'stop-1', requestedAt: '2026-12-05T10:05:00.000Z' },
              },
              { status: 202 },
            )
          : new Response(null, { status: 202 });
      },
    };
  }
}

const actions = new MissionControlMissionRunActions({
  apiBaseUrl: 'https://api.example.test',
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('MissionControlMissionRunActions', () => {
  it.each([
    ['pauseMission', '/api/tasks/task-1/pause'],
    ['resumeMission', '/api/tasks/task-1/resume'],
    ['stopMission', '/api/tasks/task-1/stop'],
  ] as const)('posts %s to %s', async (action, path) => {
    const post = new Post();

    await expect(actions[action](post.event)).resolves.toEqual({
      missionControl: { message: null },
    });
    expect(post.sent).toEqual([`POST ${path}`]);
  });

  it('asks a stop of the reported mission when no task is posted', async () => {
    const post = new Post({ fields: {} });

    await expect(actions.stopMission(post.event)).resolves.toEqual({
      missionStop: { message: null },
    });
    expect(post.sent).toEqual(['POST /objectives/E_passkeys/mission/stop']);
  });

  it('refuses a pause that names no task without calling Mission Control', async () => {
    const post = new Post({ fields: {} });

    await expect(actions.pauseMission(post.event)).resolves.toMatchObject({
      status: 400,
    });
    expect(post.sent).toEqual([]);
  });

  it('refuses a stop whose task is empty without calling Mission Control', async () => {
    const post = new Post({ fields: { taskId: '' } });

    await expect(actions.stopMission(post.event)).resolves.toMatchObject({
      status: 400,
      data: {
        missionControl: { message: 'That isn’t a mission Dash can change.' },
      },
    });
    expect(post.sent).toEqual([]);
  });

  it.each(['pauseMission', 'stopMission'] as const)(
    'says on %s that a mission has already ended',
    async (action) => {
      const post = new Post({ refusal: { status: 409, code: 'TASK_ENDED' } });

      await expect(actions[action](post.event)).resolves.toMatchObject({
        status: 409,
        data: {
          missionControl: { message: 'That mission has already ended.' },
        },
      });
    },
  );
});
