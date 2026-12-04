import { describe, expect, it } from 'vitest';
import { HttpNeedsYouDiagnostics } from '#lib/api/needs-you-diagnostics/needs-you-diagnostics.ts';
import { DiagnosticsFixtures } from '#lib/api/needs-you-diagnostics/__tests__/support/diagnostics-fixtures.ts';
import { MissionControlError } from '#lib/api/mission-control-error.ts';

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

describe('HttpNeedsYouDiagnostics', () => {
  it('reads GET /needs-you/diagnostics with credentials and parses the times', async () => {
    const recording = new RecordingFetch({
      response: () => Response.json(DiagnosticsFixtures.body()),
    });
    const client = new HttpNeedsYouDiagnostics({
      baseUrl: 'https://api.example.test/mc',
      fetch: recording.fetch,
    });

    const diagnostics = await client.read();

    expect(recording.calls[0]?.url).toBe(
      'https://api.example.test/mc/needs-you/diagnostics',
    );
    expect(recording.calls[0]?.init).toMatchObject({
      method: 'GET',
      credentials: 'include',
    });
    expect(diagnostics.majorBreakRecordingStartedAt).toEqual(
      new Date('2026-12-02T09:00:00.000Z'),
    );
    expect(diagnostics.candidates[0]?.decidedAt).toEqual(
      new Date('2026-12-04T11:05:00.000Z'),
    );
    expect(diagnostics.mentionThreshold).toBe(0.7);
  });

  it('rejects with a MissionControlError when Mission Control refuses', async () => {
    const client = new HttpNeedsYouDiagnostics({
      baseUrl: 'https://api.example.test',
      fetch: new RecordingFetch({
        response: () =>
          Response.json(
            { code: 'SIGN_IN_REQUIRED', message: 'Sign in' },
            { status: 401 },
          ),
      }).fetch,
    });

    await expect(client.read()).rejects.toBeInstanceOf(MissionControlError);
  });
});

describe('HttpNeedsYouDiagnostics refusing answers', () => {
  it('refuses an answer that is not the documented shape', async () => {
    const client = new HttpNeedsYouDiagnostics({
      baseUrl: 'https://api.example.test',
      fetch: new RecordingFetch({
        response: () => Response.json({ candidates: [{ id: 'nope' }] }),
      }).fetch,
    });

    await expect(client.read()).rejects.toBeInstanceOf(Error);
  });

  it('accepts a candidate link that is plain http, as a self-hosted provider can give', async () => {
    const body = DiagnosticsFixtures.body();
    const [mention] = body.candidates;
    const client = new HttpNeedsYouDiagnostics({
      baseUrl: 'https://api.example.test',
      fetch: new RecordingFetch({
        response: () =>
          Response.json({
            ...body,
            candidates: [
              { ...mention, url: 'http://jira.example.test/browse/ACME-1' },
            ],
          }),
      }).fetch,
    });

    const diagnostics = await client.read();

    expect(diagnostics.candidates[0]?.url).toBe(
      'http://jira.example.test/browse/ACME-1',
    );
  });

  it('refuses a candidate link that is not http or https, which the page would otherwise open', async () => {
    const body = DiagnosticsFixtures.body();
    const [mention] = body.candidates;
    const client = new HttpNeedsYouDiagnostics({
      baseUrl: 'https://api.example.test',
      fetch: new RecordingFetch({
        response: () =>
          Response.json({
            ...body,
            candidates: [{ ...mention, url: 'javascript:alert(1)' }],
          }),
      }).fetch,
    });

    await expect(client.read()).rejects.toBeInstanceOf(Error);
  });
});
