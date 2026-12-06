import { isActionFailure } from '@sveltejs/kit';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  MissionControlMissionStopAction,
  type MissionStopActionEvent,
} from '#lib/server/objectives/mission-stop-action.ts';

/** One form post on an objective's page, with Mission Control queuing the stop or refusing it with `status` and `code`. */
class Post {
  readonly sent: { url: string; method: string }[] = [];
  private readonly refusal: { status: number; code: string } | undefined;

  constructor(props: { refusal?: { status: number; code: string } } = {}) {
    this.refusal = props.refusal;
  }

  get event(): MissionStopActionEvent {
    return {
      params: { id: 'E_passkeys' },
      fetch: async (input, init) => {
        this.sent.push({
          url: new URL(String(input)).pathname,
          method: init?.method ?? 'GET',
        });
        return this.refusal === undefined
          ? Response.json(
              {
                stop: {
                  id: '4d2f3f9e-0000-4000-8000-000000000000',
                  requestedAt: '2026-12-05T10:05:00.000Z',
                },
              },
              { status: 202 },
            )
          : Response.json(
              { code: this.refusal.code },
              { status: this.refusal.status },
            );
      },
    };
  }
}

const action = new MissionControlMissionStopAction({
  apiBaseUrl: 'https://api.example.test',
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('MissionControlMissionStopAction stopMission', () => {
  it('asks Mission Control to queue a stop for the objective on the page', async () => {
    const post = new Post();

    await expect(action.stopMission(post.event)).resolves.toEqual({
      missionStop: { message: null },
    });
    expect(post.sent).toEqual([
      { url: '/objectives/E_passkeys/mission/stop', method: 'POST' },
    ]);
  });

  it.each([
    [404, 'MISSION_NOT_FOUND', 'No mission is running'],
    [409, 'MISSION_COMPLETE', 'already complete'],
  ])('says why a %s %s refusal was not taken', async (status, code, words) => {
    const reply = await action.stopMission(
      new Post({ refusal: { status, code } }).event,
    );

    expect(isActionFailure(reply)).toBe(true);
    expect(reply).toMatchObject({
      status,
      data: { missionStop: { message: expect.stringContaining(words) } },
    });
  });

  it('keeps the page when Mission Control is unreachable', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    const reply = await action.stopMission(
      new Post({ refusal: { status: 503, code: 'UNAVAILABLE' } }).event,
    );

    expect(reply).toMatchObject({
      status: 503,
      data: { missionStop: { message: expect.stringContaining('Try again') } },
    });
  });
});
