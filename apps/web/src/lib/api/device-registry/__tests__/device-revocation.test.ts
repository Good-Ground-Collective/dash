import { describe, expect, it } from 'vitest';
import { HttpDeviceRevocation } from '#lib/api/device-registry/device-revocation.ts';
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

describe('HttpDeviceRevocation', () => {
  it('revokes a device with credentials and the device id', async () => {
    const recorder = new RecordingFetch({
      response: () => Response.json({ success: true }),
    });
    const devices = new HttpDeviceRevocation({
      baseUrl,
      fetch: recorder.fetch,
    });

    await devices.revoke({ deviceId: 'd1' });

    expect(recorder.calls[0]?.url).toBe(
      'https://api.example.test/api/auth/device-tokens/revoke',
    );
    expect(recorder.calls[0]?.init?.method).toBe('POST');
    expect(recorder.calls[0]?.init?.credentials).toBe('include');
    expect(recorder.calls[0]?.init?.body).toBe(
      JSON.stringify({ deviceId: 'd1' }),
    );
  });

  it.each([
    [403, 'SESSION_NOT_FRESH'],
    [404, 'DEVICE_NOT_FOUND'],
  ])('rejects with Mission Control’s code on %i', async (status, code) => {
    const recorder = new RecordingFetch({
      response: () => Response.json({ code, message: code }, { status }),
    });
    const devices = new HttpDeviceRevocation({
      baseUrl,
      fetch: recorder.fetch,
    });

    const failure = await devices.revoke({ deviceId: 'd1' }).catch((e) => e);

    expect(failure).toBeInstanceOf(MissionControlError);
    expect(failure).toMatchObject({ status, code });
  });
});
