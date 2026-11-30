import { describe, expect, it } from 'vitest';
import type { BrowserSubscription } from '#lib/push/push-contracts.ts';
import type { PushAvailability, PushDevice } from '#lib/push/push-device.ts';
import { PushPermissionDeniedError } from '#lib/push/push-errors.ts';
import { RegisteredPushOptIn } from '#lib/push/push-opt-in.ts';
import type { PushRegistry } from '#lib/push/push-registry.ts';

const subscription: BrowserSubscription = {
  endpoint: 'https://fcm.googleapis.com/fcm/send/abc',
  keys: { p256dh: 'p', auth: 'a' },
};

class FakeDevice implements PushDevice {
  current: BrowserSubscription | null = null;
  readonly asked: string[] = [];
  private readonly props: { availability: PushAvailability; declines: boolean };

  constructor(
    props: { availability?: PushAvailability; declines?: boolean } = {},
  ) {
    this.props = { availability: 'ready', declines: false, ...props };
  }

  async availability(): Promise<PushAvailability> {
    return this.props.availability;
  }

  async subscription(): Promise<BrowserSubscription | null> {
    return this.current;
  }

  async subscribe(props: { publicKey: string }): Promise<BrowserSubscription> {
    this.asked.push(props.publicKey);
    if (this.props.declines) throw new PushPermissionDeniedError();
    this.current = subscription;
    return subscription;
  }

  async unsubscribe(): Promise<void> {
    this.current = null;
  }
}

class FakeRegistry implements PushRegistry {
  readonly registered: string[] = [];
  private readonly failure: Error | null;
  private readonly unregisterFailure: Error | null;

  constructor(props: { failure?: Error; unregisterFailure?: Error } = {}) {
    this.failure = props.failure ?? null;
    this.unregisterFailure = props.unregisterFailure ?? props.failure ?? null;
  }

  async publicKey(): Promise<string> {
    return 'the-key';
  }

  async register(added: BrowserSubscription): Promise<void> {
    if (this.failure !== null) throw this.failure;
    this.registered.push(added.endpoint);
  }

  async unregister(props: { endpoint: string }): Promise<void> {
    if (this.unregisterFailure !== null) throw this.unregisterFailure;
    this.registered.splice(this.registered.indexOf(props.endpoint), 1);
  }
}

describe('RegisteredPushOptIn', () => {
  it('subscribes with the registry’s key and registers the browser', async () => {
    const device = new FakeDevice();
    const registry = new FakeRegistry();
    const optIn = new RegisteredPushOptIn({ device, registry });

    await optIn.turnOn();

    expect(device.asked).toEqual(['the-key']);
    expect(registry.registered).toEqual([subscription.endpoint]);
    expect(await optIn.status()).toBe('on');
  });

  it('leaves the browser unsubscribed when the registry refuses', async () => {
    const device = new FakeDevice();
    const optIn = new RegisteredPushOptIn({
      device,
      registry: new FakeRegistry({ failure: new Error('refused') }),
    });

    await expect(optIn.turnOn()).rejects.toThrow('refused');

    expect(await optIn.status()).toBe('off');
  });
});

describe('RegisteredPushOptIn declined', () => {
  it('registers nothing when the person declines permission', async () => {
    const registry = new FakeRegistry();
    const optIn = new RegisteredPushOptIn({
      device: new FakeDevice({ declines: true }),
      registry,
    });

    await expect(optIn.turnOn()).rejects.toBeInstanceOf(
      PushPermissionDeniedError,
    );

    expect(registry.registered).toEqual([]);
  });
});

describe('RegisteredPushOptIn turning off and status', () => {
  it('unregisters the browser and drops its subscription when turned off', async () => {
    const device = new FakeDevice();
    const registry = new FakeRegistry();
    const optIn = new RegisteredPushOptIn({ device, registry });
    await optIn.turnOn();

    await optIn.turnOff();

    expect(registry.registered).toEqual([]);
    expect(await optIn.status()).toBe('off');
  });

  it('keeps the subscription when the registry refuses to unregister', async () => {
    const device = new FakeDevice();
    device.current = subscription;
    const optIn = new RegisteredPushOptIn({
      device,
      registry: new FakeRegistry({ unregisterFailure: new Error('refused') }),
    });

    await expect(optIn.turnOff()).rejects.toThrow('refused');

    expect(await optIn.status()).toBe('on');
  });

  it('registers a subscription Mission Control has lost before reporting on', async () => {
    const device = new FakeDevice();
    device.current = subscription;
    const registry = new FakeRegistry();
    const optIn = new RegisteredPushOptIn({ device, registry });

    expect(await optIn.status()).toBe('on');

    expect(registry.registered).toEqual([subscription.endpoint]);
  });

  it.each(['unsupported', 'needs-home-screen', 'blocked'] as const)(
    'reports %s without looking for a subscription',
    async (availability) => {
      const optIn = new RegisteredPushOptIn({
        device: new FakeDevice({ availability }),
        registry: new FakeRegistry(),
      });

      expect(await optIn.status()).toBe(availability);
    },
  );
});
