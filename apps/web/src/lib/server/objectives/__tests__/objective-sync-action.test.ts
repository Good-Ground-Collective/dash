import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  MissionControlObjectiveSyncAction,
  type ObjectiveSyncActionEvent,
} from '#lib/server/objectives/objective-sync-action.ts';

const action = new MissionControlObjectiveSyncAction({
  apiBaseUrl: 'https://api.example.test',
});

/** One Sync now post on an objective's page, with Mission Control answering `response`. */
class Post {
  static answered(response: Response): ObjectiveSyncActionEvent {
    return { params: { id: 'E_passkeys' }, fetch: async () => response };
  }
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('MissionControlObjectiveSyncAction syncNow', () => {
  it('reports nothing to say when the read was accepted', async () => {
    const accepted = Response.json(
      { connectionId: 'c-acme', startedAt: '2026-12-25T10:00:00.000Z' },
      { status: 202 },
    );

    await expect(action.syncNow(Post.answered(accepted))).resolves.toEqual({
      objectiveSync: { message: null, retryAfterSeconds: null },
    });
  });

  it('says how long the cooldown lasts', async () => {
    const refusal = Response.json(
      { code: 'OBJECTIVE_SYNC_COOLDOWN', retryAfterSeconds: 42 },
      { status: 429 },
    );

    await expect(action.syncNow(Post.answered(refusal))).resolves.toMatchObject(
      {
        status: 429,
        data: {
          objectiveSync: {
            message: 'Try again in 42 s',
            retryAfterSeconds: 42,
          },
        },
      },
    );
  });

  it.each([
    [401, 'SIGN_IN_REQUIRED', 'Sign in again'],
    [404, 'OBJECTIVE_NOT_FOUND', 'no longer in your trackers'],
    [503, 'UNAVAILABLE', 'Try again'],
  ])('says why a %s %s refusal was not taken', async (status, code, words) => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    const reply = await action.syncNow(
      Post.answered(Response.json({ code }, { status })),
    );

    expect(reply).toMatchObject({
      status,
      data: { objectiveSync: { message: expect.stringContaining(words) } },
    });
  });
});

describe('MissionControlObjectiveSyncAction syncNow without an answer', () => {
  it('answers 502 with the generic refusal', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    const reply = await action.syncNow({
      params: { id: 'E_passkeys' },
      fetch: vi.fn().mockRejectedValue(new TypeError('fetch failed')),
    });

    const wanted = {
      status: 502,
      data: {
        objectiveSync: {
          message: 'Mission Control didn’t take that. Try again.',
          retryAfterSeconds: null,
        },
      },
    };
    expect(
      reply,
      `got ${JSON.stringify(reply)}, wanted ${JSON.stringify(wanted)}`,
    ).toMatchObject(wanted);
    expect(
      warn,
      `got ${String(warn.mock.calls.length)} console.warn calls, wanted 1`,
    ).toHaveBeenCalledOnce();
  });
});
