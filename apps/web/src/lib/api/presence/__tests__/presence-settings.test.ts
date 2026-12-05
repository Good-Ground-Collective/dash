import { describe, expect, it } from 'vitest';
import { MissionControlError } from '#lib/api/mission-control-error.ts';
import { HttpPresenceSettings } from '#lib/api/presence/presence-settings.ts';

const presence = { away: true, updatedAt: '2026-12-04T09:00:00.000Z' };

class RecordingFetch {
  readonly calls: { url: string; init: RequestInit | undefined }[] = [];
  private readonly response: () => Response;

  constructor(props: { response: () => Response }) {
    this.response = props.response;
  }

  readonly fetch: typeof fetch = async (input, init) => {
    this.calls.push({ url: String(input), init });
    return this.response();
  };
}

describe('HttpPresenceSettings', () => {
  it('reads GET /api/people/me/presence with credentials', async () => {
    const recording = new RecordingFetch({
      response: () => Response.json(presence),
    });
    const client = new HttpPresenceSettings({
      baseUrl: 'https://api.example.test/mc',
      fetch: recording.fetch,
    });

    await expect(client.read()).resolves.toEqual(presence);

    expect(recording.calls[0]?.url).toBe(
      'https://api.example.test/mc/api/people/me/presence',
    );
    expect(recording.calls[0]?.init?.credentials).toBe('include');
  });

  it('puts the choice as JSON and answers the presence as it now stands', async () => {
    const recording = new RecordingFetch({
      response: () => Response.json(presence),
    });
    const client = new HttpPresenceSettings({
      baseUrl: 'https://api.example.test',
      fetch: recording.fetch,
    });

    await expect(client.set({ away: true })).resolves.toEqual(presence);

    const init = recording.calls[0]?.init;
    expect(init?.method).toBe('PUT');
    expect(init?.body).toBe(JSON.stringify({ away: true }));
    expect(new Headers(init?.headers).get('content-type')).toBe(
      'application/json',
    );
  });

  it('rejects with the error Mission Control sent', async () => {
    const client = new HttpPresenceSettings({
      baseUrl: 'https://api.example.test',
      fetch: async () =>
        Response.json({ code: 'SIGN_IN_REQUIRED' }, { status: 401 }),
    });

    await expect(client.read()).rejects.toBeInstanceOf(MissionControlError);
  });
});
