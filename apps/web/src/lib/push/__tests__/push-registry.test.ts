import { describe, expect, it } from 'vitest';
import { MissionControlError } from '#lib/api/mission-control-error.ts';
import { HttpPushRegistry } from '#lib/push/push-registry.ts';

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

const subscription = {
  endpoint: 'https://fcm.googleapis.com/fcm/send/abc',
  keys: { p256dh: 'p', auth: 'a' },
};

describe('HttpPushRegistry', () => {
  it('reads the public key with credentials', async () => {
    const recorder = new RecordingFetch({
      response: () => Response.json({ publicKey: 'the-key' }),
    });
    const registry = new HttpPushRegistry({
      baseUrl: 'https://api.example.test',
      fetch: recorder.fetch,
    });

    expect(await registry.publicKey()).toBe('the-key');

    expect(recorder.calls[0]?.url).toBe(
      'https://api.example.test/api/push/public-key',
    );
    expect(recorder.calls[0]?.init).toMatchObject({ credentials: 'include' });
  });

  it('posts the subscription as the browser reports it', async () => {
    const recorder = new RecordingFetch({
      response: () => new Response(null, { status: 204 }),
    });
    const registry = new HttpPushRegistry({
      baseUrl: 'https://api.example.test',
      fetch: recorder.fetch,
    });

    await registry.register(subscription);

    expect(recorder.calls[0]?.url).toBe(
      'https://api.example.test/api/push/subscriptions',
    );
    expect(recorder.calls[0]?.init).toMatchObject({
      method: 'POST',
      credentials: 'include',
      body: JSON.stringify(subscription),
    });
  });

  it('deletes by endpoint', async () => {
    const recorder = new RecordingFetch({
      response: () => new Response(null, { status: 204 }),
    });
    const registry = new HttpPushRegistry({
      baseUrl: 'https://api.example.test',
      fetch: recorder.fetch,
    });

    await registry.unregister({ endpoint: subscription.endpoint });

    expect(recorder.calls[0]?.init).toMatchObject({
      method: 'DELETE',
      body: JSON.stringify({ endpoint: subscription.endpoint }),
    });
  });

  it('rejects with Mission Control’s status when push is not configured', async () => {
    const registry = new HttpPushRegistry({
      baseUrl: 'https://api.example.test',
      fetch: new RecordingFetch({
        response: () =>
          Response.json({ code: 'PUSH_NOT_CONFIGURED' }, { status: 409 }),
      }).fetch,
    });

    const reading = registry.publicKey();

    await expect(reading).rejects.toBeInstanceOf(MissionControlError);
    await expect(reading).rejects.toMatchObject({ status: 409 });
  });
});
