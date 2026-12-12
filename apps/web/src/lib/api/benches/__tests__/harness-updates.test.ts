import { describe, expect, it } from 'vitest';
import { HttpHarnessUpdates } from '#lib/api/benches/harness-updates.ts';
import { MissionControlError } from '#lib/api/mission-control-error.ts';

const matrix = {
  benchId: 'studio-mac',
  canUpdate: true,
  harnesses: [
    {
      id: 'claude-code',
      installedVersion: '2.1.0',
      latestVersion: '2.2.0',
      behind: true,
      updatable: true,
      latestCommand: null,
    },
  ],
  actions: [
    { id: 'bench-daemon', latestCommand: null },
    { id: 'claude-plugins', latestCommand: null },
  ],
};

class RecordingFetch {
  readonly calls: { url: string; init: RequestInit | undefined }[] = [];
  private readonly respond: () => Response;

  constructor(respond: () => Response) {
    this.respond = respond;
  }

  readonly fetch: typeof fetch = async (input, init) => {
    this.calls.push({ url: String(input), init });
    return this.respond();
  };

  client(): HttpHarnessUpdates {
    return new HttpHarnessUpdates({
      baseUrl: 'https://api.example.test/mc',
      fetch: this.fetch,
    });
  }
}

describe('HttpHarnessUpdates', () => {
  it('reads a bench’s harnesses with credentials', async () => {
    const recording = new RecordingFetch(() => Response.json(matrix));

    const read = await recording.client().matrix({ benchId: 'studio mac' });

    expect(read).toEqual(matrix);
    expect(recording.calls[0]?.url).toBe(
      'https://api.example.test/mc/api/benches/studio%20mac/harness-updates',
    );
    expect(recording.calls[0]?.init).toMatchObject({
      method: 'GET',
      credentials: 'include',
    });
  });

  it('asks for an update by posting the harness id and nothing else', async () => {
    const recording = new RecordingFetch(() =>
      Response.json(
        {
          commandId: '4d2f3f9e-0000-4000-8000-000000000000',
          harnessId: 'claude-code',
          status: 'pending',
          requestedAt: '2026-11-30T12:00:00.000Z',
          completedAt: null,
          exitStatus: null,
          outputTail: null,
          versionAfter: null,
        },
        { status: 201 },
      ),
    );

    const command = await recording
      .client()
      .request({ benchId: 'studio-mac', harnessId: 'claude-code' });

    expect(command.status).toBe('pending');
    expect(recording.calls[0]?.init).toMatchObject({
      method: 'POST',
      credentials: 'include',
      body: '{"harnessId":"claude-code"}',
    });
  });

  it('rejects with Mission Control’s code when the bench was not paired for updates', async () => {
    const recording = new RecordingFetch(() =>
      Response.json(
        { code: 'BENCH_HARNESS_UPDATE_NOT_GRANTED' },
        { status: 403 },
      ),
    );

    await expect(
      recording
        .client()
        .request({ benchId: 'studio-mac', harnessId: 'claude-code' }),
    ).rejects.toMatchObject({
      constructor: MissionControlError,
      status: 403,
      code: 'BENCH_HARNESS_UPDATE_NOT_GRANTED',
    });
  });
});

describe('HttpHarnessUpdates actions', () => {
  it('reads a matrix from a Mission Control that sends no actions as having none', async () => {
    const { actions: _sent, ...older } = matrix;
    const recording = new RecordingFetch(() => Response.json(older));

    const read = await recording.client().matrix({ benchId: 'studio-mac' });

    expect(read.actions).toEqual([]);
  });
});
