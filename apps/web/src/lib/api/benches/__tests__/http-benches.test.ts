import { describe, expect, it } from 'vitest';
import { HttpBenches } from '#lib/api/benches/http-benches.ts';
import { MissionControlError } from '#lib/api/mission-control-error.ts';
import { SampleBenches } from '#lib/benches/__tests__/support/sample-benches.ts';

class RecordingFetch {
  readonly calls: { url: string; init: RequestInit | undefined }[] = [];

  constructor(private readonly respond: () => Response) {}

  readonly fetch: typeof fetch = async (input, init) => {
    this.calls.push({ url: String(input), init });
    return this.respond();
  };

  client(): HttpBenches {
    return new HttpBenches({
      baseUrl: 'https://api.example.test/mc',
      fetch: this.fetch,
    });
  }
}

describe('HttpBenches', () => {
  it('lists the benches with credentials', async () => {
    const state = SampleBenches.state('mac');
    const recording = new RecordingFetch(() =>
      Response.json({ benches: [state] }),
    );

    const benches = await recording.client().list();

    expect(benches).toEqual([state]);
    expect(recording.calls[0]?.url).toBe(
      'https://api.example.test/mc/api/benches',
    );
    expect(recording.calls[0]?.init).toMatchObject({
      method: 'GET',
      credentials: 'include',
    });
  });

  it('reads an unknown hue as neutral', async () => {
    const recording = new RecordingFetch(() =>
      Response.json({
        benches: [{ ...SampleBenches.state('mac'), hue: 'plaid' }],
      }),
    );

    expect((await recording.client().list())[0]?.hue).toBe('neutral');
  });

  it('asks for one bench’s measurements over a range', async () => {
    const series = {
      benchId: 'mac',
      from: '2026-11-30T11:00:00.000Z',
      to: '2026-11-30T12:00:00.000Z',
      samples: [SampleBenches.sample()],
      rollups: [],
    };
    const recording = new RecordingFetch(() => Response.json(series));

    const answer = await recording.client().metrics({
      benchId: 'mac',
      from: new Date(series.from),
      to: new Date(series.to),
    });

    expect(answer).toEqual(series);
    expect(recording.calls[0]?.url).toBe(
      'https://api.example.test/mc/api/benches/mac/metrics?from=2026-11-30T11%3A00%3A00.000Z&to=2026-11-30T12%3A00%3A00.000Z',
    );
  });

  it('rejects with Mission Control’s code when signed out', async () => {
    const recording = new RecordingFetch(() =>
      Response.json({ code: 'SIGN_IN_REQUIRED' }, { status: 401 }),
    );

    await expect(recording.client().list()).rejects.toMatchObject({
      constructor: MissionControlError,
      code: 'SIGN_IN_REQUIRED',
    });
  });
});
