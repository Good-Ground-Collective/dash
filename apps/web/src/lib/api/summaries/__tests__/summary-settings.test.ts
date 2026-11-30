import { describe, expect, it } from 'vitest';
import { MissionControlError } from '#lib/api/mission-control-error.ts';
import { HttpSummarySettings } from '#lib/api/summaries/summary-settings.ts';

const settings = {
  configured: true,
  enabled: true,
  budget: { month: '2026-11', spentUsd: 0.5, capUsd: 5, reached: false },
  stoppedBecause: null,
};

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

describe('HttpSummarySettings', () => {
  it('reads GET /summaries/settings with credentials', async () => {
    const recording = new RecordingFetch({
      response: () => Response.json(settings),
    });
    const client = new HttpSummarySettings({
      baseUrl: 'https://api.example.test/mc',
      fetch: recording.fetch,
    });

    await expect(client.read()).resolves.toEqual(settings);

    expect(recording.calls[0]?.url).toBe(
      'https://api.example.test/mc/summaries/settings',
    );
    expect(recording.calls[0]?.init?.credentials).toBe('include');
  });

  it('puts the choice and answers the settings as they now stand', async () => {
    const recording = new RecordingFetch({
      response: () => Response.json({ ...settings, enabled: false }),
    });
    const client = new HttpSummarySettings({
      baseUrl: 'https://api.example.test',
      fetch: recording.fetch,
    });

    const answered = await client.choose({ enabled: false });

    expect(answered.enabled).toBe(false);
    expect(recording.calls[0]?.init?.method).toBe('PUT');
    expect(recording.calls[0]?.init?.body).toBe('{"enabled":false}');
  });

  it('rejects with Mission Control’s refusal', async () => {
    const client = new HttpSummarySettings({
      baseUrl: 'https://api.example.test',
      fetch: new RecordingFetch({
        response: () =>
          Response.json({ code: 'SIGN_IN_REQUIRED' }, { status: 401 }),
      }).fetch,
    });

    await expect(client.read()).rejects.toMatchObject({
      constructor: MissionControlError,
      status: 401,
      code: 'SIGN_IN_REQUIRED',
    });
  });
});
