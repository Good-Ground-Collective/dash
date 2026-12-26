import { describe, expect, it } from 'vitest';
import { MissionControlError } from '#lib/api/mission-control-error.ts';
import { HttpObjectiveSync } from '#lib/api/objective-sync/http-objective-sync.ts';
import { ObjectiveSyncCooldownError } from '#lib/api/objective-sync/objective-sync-cooldown-error.ts';

/** A client whose Mission Control gives one `response`, keeping what was sent to it. */
class Answered {
  static client(response: Response, sent: string[] = []): HttpObjectiveSync {
    return new HttpObjectiveSync({
      baseUrl: 'https://api.example.test',
      fetch: async (input, init) => {
        const { pathname } = new URL(String(input));
        sent.push(`${init?.method ?? 'GET'} ${pathname}`);
        return response;
      },
    });
  }
}

describe('HttpObjectiveSync syncNow', () => {
  it('posts to the objective’s sync route and reads what was accepted', async () => {
    const sent: string[] = [];
    const accepted = Response.json(
      { connectionId: 'c-acme', startedAt: '2026-12-25T10:00:00.000Z' },
      { status: 202 },
    );

    await expect(
      Answered.client(accepted, sent).syncNow({ id: 'E_passkeys' }),
    ).resolves.toEqual({
      connectionId: 'c-acme',
      startedAt: new Date('2026-12-25T10:00:00.000Z'),
    });
    expect(sent).toEqual(['POST /objectives/E_passkeys/sync']);
  });

  it('names the wait of a cooldown refusal', async () => {
    const refusal = Response.json(
      { code: 'OBJECTIVE_SYNC_COOLDOWN', retryAfterSeconds: 42 },
      { status: 429 },
    );

    const rejected = Answered.client(refusal).syncNow({ id: 'E_passkeys' });

    await expect(rejected).rejects.toBeInstanceOf(ObjectiveSyncCooldownError);
    await expect(rejected).rejects.toMatchObject({ retryAfterSeconds: 42 });
  });

  it('keeps any other 429 as a plain refusal', async () => {
    const refusal = Response.json({ code: 'SLOW_DOWN' }, { status: 429 });

    const rejected = Answered.client(refusal).syncNow({ id: 'E_passkeys' });

    await expect(rejected).rejects.toBeInstanceOf(MissionControlError);
    await expect(rejected).rejects.not.toBeInstanceOf(
      ObjectiveSyncCooldownError,
    );
    await expect(rejected).rejects.toMatchObject({
      status: 429,
      code: 'SLOW_DOWN',
    });
  });
});
