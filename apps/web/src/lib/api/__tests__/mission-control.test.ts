import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { HttpMissionControl } from '#lib/api/mission-control.ts';
import { MissionControlError } from '#lib/api/mission-control-error.ts';

class RecordingFetch {
  readonly calls: { url: string; init: RequestInit | undefined }[] = [];
  private readonly respond: (
    init: RequestInit | undefined,
  ) => Promise<Response>;

  constructor(props: {
    respond: (init: RequestInit | undefined) => Promise<Response>;
  }) {
    this.respond = props.respond;
  }

  readonly fetch: typeof fetch = async (input, init) => {
    this.calls.push({ url: String(input), init });
    return this.respond(init);
  };
}

const baseUrl = 'https://api.example.test';

describe('HttpMissionControl', () => {
  it('returns the signed-in viewer and sends credentials', async () => {
    const recorder = new RecordingFetch({
      respond: async () =>
        Response.json({
          session: { id: 's1' },
          user: {
            id: 'u1',
            name: 'Ada Lovelace',
            email: 'ada@example.com',
            theme: 'characters',
            colorMode: 'dark',
            timeZone: 'Europe/London',
          },
        }),
    });
    const missionControl = new HttpMissionControl({
      baseUrl,
      fetch: recorder.fetch,
    });

    await expect(missionControl.getViewer()).resolves.toEqual({
      id: 'u1',
      name: 'Ada Lovelace',
      email: 'ada@example.com',
      theme: 'characters',
      colorMode: 'dark',
      timeZone: 'Europe/London',
    });
    expect(recorder.calls[0]?.url).toBe(
      'https://api.example.test/api/auth/get-session',
    );
    expect(recorder.calls[0]?.init?.credentials).toBe('include');
  });

  it('keeps a path prefix on the base URL', async () => {
    const recorder = new RecordingFetch({
      respond: async () => Response.json(null),
    });
    const missionControl = new HttpMissionControl({
      baseUrl: 'https://api.example.test/mc?region=eu',
      fetch: recorder.fetch,
    });

    await missionControl.getViewer();
    expect(recorder.calls[0]?.url).toBe(
      'https://api.example.test/mc/api/auth/get-session',
    );
  });

  it('returns null when there is no session', async () => {
    const recorder = new RecordingFetch({
      respond: async () => Response.json(null),
    });
    const missionControl = new HttpMissionControl({
      baseUrl,
      fetch: recorder.fetch,
    });

    await expect(missionControl.getViewer()).resolves.toBeNull();
  });
});

describe('HttpMissionControl failures', () => {
  it('rejects a 200 answer whose body is not JSON, rather than reporting no viewer', async () => {
    const recorder = new RecordingFetch({
      respond: async () => new Response('<html>proxy</html>', { status: 200 }),
    });
    const missionControl = new HttpMissionControl({
      baseUrl,
      fetch: recorder.fetch,
    });

    await expect(missionControl.getViewer()).rejects.toBeInstanceOf(
      MissionControlError,
    );
  });

  it('throws a MissionControlError for a non-2xx answer', async () => {
    const recorder = new RecordingFetch({
      respond: async () => new Response('nope', { status: 503 }),
    });
    const missionControl = new HttpMissionControl({
      baseUrl,
      fetch: recorder.fetch,
    });

    await expect(missionControl.getViewer()).rejects.toBeInstanceOf(
      MissionControlError,
    );
  });

  it('rejects a session that does not match the schema', async () => {
    const recorder = new RecordingFetch({
      respond: async () => Response.json({ user: { id: 'u1' } }),
    });
    const missionControl = new HttpMissionControl({
      baseUrl,
      fetch: recorder.fetch,
    });

    await expect(missionControl.getViewer()).rejects.toBeInstanceOf(z.ZodError);
  });

  it('gives up once the timeout elapses', async () => {
    const recorder = new RecordingFetch({
      respond: async (init) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            reject(new Error('aborted after timeout'));
          });
        }),
    });
    const missionControl = new HttpMissionControl({
      baseUrl,
      fetch: recorder.fetch,
      timeoutMs: 10,
    });

    await expect(missionControl.getViewer()).rejects.toThrow(
      'aborted after timeout',
    );
  });
});

describe('HttpMissionControl configuration', () => {
  it('refuses a base URL that is not http or https', () => {
    const recorder = new RecordingFetch({
      respond: async () => Response.json(null),
    });

    expect(
      () =>
        new HttpMissionControl({
          baseUrl: 'ftp://mc.example',
          fetch: recorder.fetch,
        }),
    ).toThrow();
  });

  it('refuses a base URL that is not a URL', () => {
    const recorder = new RecordingFetch({
      respond: async () => Response.json(null),
    });

    expect(
      () =>
        new HttpMissionControl({ baseUrl: 'not a url', fetch: recorder.fetch }),
    ).toThrow();
  });
});

describe('HttpMissionControl setup checklist', () => {
  it('reads the checklist from /onboarding/checklist with credentials', async () => {
    const items = [{ id: 'connectGitHub', done: false }];
    const recorder = new RecordingFetch({
      respond: async () => Response.json({ items }),
    });
    const missionControl = new HttpMissionControl({
      baseUrl,
      fetch: recorder.fetch,
    });

    await expect(missionControl.getSetupChecklist()).resolves.toEqual({
      items,
    });
    expect(recorder.calls[0]?.url).toBe(
      'https://api.example.test/onboarding/checklist',
    );
    expect(recorder.calls[0]?.init?.credentials).toBe('include');
  });

  it('rejects with Mission Control’s code when signed out', async () => {
    const recorder = new RecordingFetch({
      respond: async () =>
        Response.json({ code: 'SIGN_IN_REQUIRED' }, { status: 401 }),
    });
    const missionControl = new HttpMissionControl({
      baseUrl,
      fetch: recorder.fetch,
    });

    await expect(missionControl.getSetupChecklist()).rejects.toMatchObject({
      status: 401,
      code: 'SIGN_IN_REQUIRED',
    });
  });
});

describe('HttpMissionControl viewer photo', () => {
  it('reads the viewer’s photo, and drops one that is not an http(s) link', async () => {
    const viewerWith = async (image: string) =>
      new HttpMissionControl({
        baseUrl,
        fetch: new RecordingFetch({
          respond: async () =>
            Response.json({
              user: {
                id: 'u1',
                name: 'Ada Lovelace',
                email: 'ada@example.com',
                image,
                theme: 'characters',
                colorMode: null,
                timeZone: 'Europe/London',
              },
            }),
        }).fetch,
      }).getViewer();

    await expect(
      viewerWith('https://avatars.githubusercontent.com/u/1?s=72'),
    ).resolves.toMatchObject({
      image: 'https://avatars.githubusercontent.com/u/1?s=72',
    });
    await expect(viewerWith('javascript:alert(1)')).resolves.toMatchObject({
      image: null,
    });
  });
});

describe('HttpMissionControl devices', () => {
  it('lists the person’s devices oldest first', async () => {
    const recorder = new RecordingFetch({
      respond: async () =>
        Response.json({
          devices: [
            {
              id: 'd2',
              name: 'Newer',
              platform: 'ios',
              tokenStart: 'dash_dev_b',
              createdAt: '2026-11-20T00:00:00.000Z',
              lastUsedAt: null,
            },
            {
              id: 'd1',
              name: 'Older',
              platform: 'ios',
              tokenStart: 'dash_dev_a',
              createdAt: '2026-11-01T00:00:00.000Z',
              lastUsedAt: '2026-11-25T00:00:00.000Z',
            },
          ],
        }),
    });
    const missionControl = new HttpMissionControl({
      baseUrl,
      fetch: recorder.fetch,
    });

    const devices = await missionControl.listDeviceTokens();

    expect(devices.map((device) => device.id)).toEqual(['d1', 'd2']);
    expect(recorder.calls[0]?.url).toBe(
      'https://api.example.test/api/auth/device-tokens/list',
    );
    expect(recorder.calls[0]?.init?.credentials).toBe('include');
  });
});
