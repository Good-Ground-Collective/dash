import { describe, expect, it } from 'vitest';
import { HttpBenchPairing } from '#lib/api/bench-pairing/bench-pairing.ts';
import { MissionControlError } from '#lib/api/mission-control-error.ts';

const baseUrl = 'https://api.example.test';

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

describe('HttpBenchPairing', () => {
  it('claims a code with a POST and credentials', async () => {
    const recorder = new RecordingFetch({
      response: () =>
        Response.json({
          userCode: 'KXQF-7HPM',
          status: 'pending',
          expiresAt: '2026-11-30T12:15:00.000Z',
        }),
    });
    const pairing = new HttpBenchPairing({ baseUrl, fetch: recorder.fetch });

    const found = await pairing.lookup({ userCode: 'KXQF7HPM' });

    expect(found).toMatchObject({ userCode: 'KXQF-7HPM', status: 'pending' });
    expect(recorder.calls[0]?.url).toBe(
      'https://api.example.test/api/auth/bench-pairing/claim',
    );
    expect(recorder.calls[0]?.init?.method).toBe('POST');
    expect(JSON.parse(String(recorder.calls[0]?.init?.body))).toEqual({
      userCode: 'KXQF7HPM',
    });
    expect(recorder.calls[0]?.init?.credentials).toBe('include');
  });

  it('approves with the bench and the harness choice', async () => {
    const recorder = new RecordingFetch({
      response: () => Response.json({ success: true }),
    });
    const pairing = new HttpBenchPairing({ baseUrl, fetch: recorder.fetch });

    await pairing.approve({
      userCode: 'KXQF7HPM',
      benchId: 'mac-studio',
      harnessUpdate: true,
    });

    expect(recorder.calls[0]?.url).toBe(
      'https://api.example.test/api/auth/bench-pairing/approve',
    );
    expect(JSON.parse(String(recorder.calls[0]?.init?.body))).toEqual({
      userCode: 'KXQF7HPM',
      benchId: 'mac-studio',
      harnessUpdate: true,
    });
  });

  it('rejects with Mission Control’s code when approval is refused', async () => {
    const recorder = new RecordingFetch({
      response: () =>
        Response.json(
          { code: 'SESSION_NOT_FRESH', message: 'Sign in again' },
          { status: 403 },
        ),
    });
    const pairing = new HttpBenchPairing({ baseUrl, fetch: recorder.fetch });

    const refused = pairing.approve({
      userCode: 'KXQF7HPM',
      benchId: 'mac-studio',
      harnessUpdate: false,
    });

    await expect(refused).rejects.toBeInstanceOf(MissionControlError);
    await expect(refused).rejects.toMatchObject({ code: 'SESSION_NOT_FRESH' });
  });
});
