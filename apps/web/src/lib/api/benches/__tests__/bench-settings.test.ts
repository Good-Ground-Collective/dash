import { describe, expect, it } from 'vitest';
import { HttpBenchSettings } from '#lib/api/benches/bench-settings.ts';
import { MissionControlError } from '#lib/api/mission-control-error.ts';

const settings = {
  benchId: 'studio-mac',
  name: 'Studio Mac',
  pairerUserId: '10000000-0000-4000-8000-0000000000a0',
  personal: false,
  os: 'darwin',
  defaults: { watchList: ['claude'], samplingIntervalSeconds: 30 },
  overrides: { added: [], removed: [], samplingIntervalSeconds: null },
  effective: { watchList: ['claude'], samplingIntervalSeconds: 30 },
};

class RecordingFetch {
  readonly calls: { url: string; init: RequestInit | undefined }[] = [];

  constructor(private readonly respond: () => Response) {}

  readonly fetch: typeof fetch = async (input, init) => {
    this.calls.push({ url: String(input), init });
    return this.respond();
  };

  client(): HttpBenchSettings {
    return new HttpBenchSettings({
      baseUrl: 'https://api.example.test/mc',
      fetch: this.fetch,
    });
  }
}

describe('HttpBenchSettings', () => {
  it('lists the person’s benches with credentials', async () => {
    const recording = new RecordingFetch(() =>
      Response.json({ benches: [settings] }),
    );

    const benches = await recording.client().list();

    expect(benches).toEqual([settings]);
    expect(recording.calls[0]?.url).toBe(
      'https://api.example.test/mc/api/benches/settings',
    );
    expect(recording.calls[0]?.init).toMatchObject({
      method: 'GET',
      credentials: 'include',
    });
  });

  it('puts a bench’s overrides to its own URL', async () => {
    const recording = new RecordingFetch(() => Response.json(settings));
    const overrides = {
      added: ['ollama'],
      removed: [],
      samplingIntervalSeconds: 10,
    };

    await recording.client().change({ benchId: 'studio mac', overrides });

    expect(recording.calls[0]?.url).toBe(
      'https://api.example.test/mc/api/benches/studio%20mac/settings',
    );
    expect(recording.calls[0]?.init).toMatchObject({
      method: 'PUT',
      body: JSON.stringify(overrides),
    });
  });

  it('rejects with Mission Control’s code when it refuses', async () => {
    const recording = new RecordingFetch(() =>
      Response.json({ code: 'BENCH_NOT_FOUND' }, { status: 404 }),
    );

    await expect(
      recording.client().change({
        benchId: 'nowhere',
        overrides: { added: [], removed: [], samplingIntervalSeconds: null },
      }),
    ).rejects.toMatchObject({
      constructor: MissionControlError,
      status: 404,
      code: 'BENCH_NOT_FOUND',
    });
  });
});

describe('HttpBenchSettings.setPersonal', () => {
  it('puts whether a bench is Personal to its own URL', async () => {
    const recording = new RecordingFetch(() =>
      Response.json({ ...settings, personal: true }),
    );

    await expect(
      recording.client().setPersonal({ benchId: 'studio mac', personal: true }),
    ).resolves.toMatchObject({ personal: true });
    expect(recording.calls[0]?.url).toBe(
      'https://api.example.test/mc/api/benches/studio%20mac/personal',
    );
    expect(recording.calls[0]?.init).toMatchObject({
      method: 'PUT',
      credentials: 'include',
      body: JSON.stringify({ personal: true }),
    });
  });
});
