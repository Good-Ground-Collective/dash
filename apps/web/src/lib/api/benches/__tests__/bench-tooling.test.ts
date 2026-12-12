import { describe, expect, it } from 'vitest';
import { HttpBenchTooling } from '#lib/api/benches/bench-tooling.ts';
import { MissionControlError } from '#lib/api/mission-control-error.ts';

const tooling = {
  benchId: 'studio-mac',
  behind: false,
  daemon: {
    id: 'bench-daemon',
    installedVersion: '0.4.0',
    latestVersion: '0.4.0',
    behind: false,
  },
  plugins: [],
  dashHooksVersion: null,
  outdatedSessions: [],
};

class RecordingFetch {
  readonly calls: { url: string; init: RequestInit | undefined }[] = [];
  private readonly respond: () => Response;

  constructor(props: { respond: () => Response }) {
    this.respond = props.respond;
  }

  readonly fetch: typeof fetch = async (input, init) => {
    this.calls.push({ url: String(input), init });
    return this.respond();
  };

  client(): HttpBenchTooling {
    return new HttpBenchTooling({
      baseUrl: 'https://api.example.test/mc',
      fetch: this.fetch,
    });
  }
}

describe('HttpBenchTooling', () => {
  it('reads a bench’s daemon and plugin versions with credentials', async () => {
    const recording = new RecordingFetch({
      respond: () => Response.json(tooling),
    });

    const read = await recording.client().read({ benchId: 'studio mac' });

    expect(read).toEqual(tooling);
    expect(recording.calls[0]?.url).toBe(
      'https://api.example.test/mc/api/benches/studio%20mac/tooling',
    );
    expect(recording.calls[0]?.init).toMatchObject({
      method: 'GET',
      credentials: 'include',
    });
  });

  it('rejects with Mission Control’s code for a bench that isn’t the person’s', async () => {
    const recording = new RecordingFetch({
      respond: () =>
        Response.json({ code: 'BENCH_NOT_FOUND' }, { status: 404 }),
    });

    await expect(
      recording.client().read({ benchId: 'studio-mac' }),
    ).rejects.toMatchObject({
      constructor: MissionControlError,
      code: 'BENCH_NOT_FOUND',
    });
  });
});
