import { z } from 'zod';
import {
  BrowserPushDevice,
  type PushAvailability,
  type PushDevice,
} from '#lib/push/push-device.ts';
import {
  HttpPushRegistry,
  type PushRegistry,
} from '#lib/push/push-registry.ts';

export const pushOptInPropsSchema = z.object({
  device: z.custom<PushDevice>(
    (value) => value instanceof Object && 'subscribe' in value,
  ),
  registry: z.custom<PushRegistry>(
    (value) => value instanceof Object && 'register' in value,
  ),
});

export type PushOptInProps = z.input<typeof pushOptInPropsSchema>;

/** Whether this browser gets notifications: `on` and `off` when it can, otherwise why it can't. */
export type PushOptInStatus = Exclude<PushAvailability, 'ready'> | 'on' | 'off';

/** The person's choice to be notified in this browser. */
export interface PushOptIn {
  /** When this browser holds a subscription, registers it again first (idempotent), so Mission Control has it for whoever is signed in now even after a reset. */
  status(): Promise<PushOptInStatus>;
  /** Asks permission, subscribes this browser and registers it with Mission Control. Rejects with `PushPermissionDeniedError` when declined, or with a `MissionControlError`, in which case the browser is left unsubscribed. */
  turnOn(): Promise<void>;
  /** Tells Mission Control to stop, then drops this browser's subscription. Leaves the subscription in place when Mission Control refuses, so the person can try again. */
  turnOff(): Promise<void>;
}

export class RegisteredPushOptIn implements PushOptIn {
  private readonly device: PushDevice;
  private readonly registry: PushRegistry;

  constructor(props: PushOptInProps) {
    const valid = pushOptInPropsSchema.parse(props);
    this.device = valid.device;
    this.registry = valid.registry;
  }

  async status(): Promise<PushOptInStatus> {
    const availability = await this.device.availability();
    if (availability !== 'ready') return availability;

    const subscription = await this.device.subscription();
    if (subscription === null) return 'off';

    await this.registry.register(subscription);
    return 'on';
  }

  async turnOn(): Promise<void> {
    const publicKey = await this.registry.publicKey();
    const subscription = await this.device.subscribe({ publicKey });

    try {
      await this.registry.register(subscription);
    } catch (cause) {
      await this.device.unsubscribe();
      throw cause;
    }
  }

  async turnOff(): Promise<void> {
    const subscription = await this.device.subscription();
    if (subscription === null) return;

    await this.registry.unregister({ endpoint: subscription.endpoint });
    await this.device.unsubscribe();
  }

  /** For the page: this browser, and Mission Control at `baseUrl`. */
  static inBrowser(props: { baseUrl: string }): RegisteredPushOptIn {
    return new RegisteredPushOptIn({
      device: new BrowserPushDevice(),
      registry: HttpPushRegistry.inBrowser({ baseUrl: props.baseUrl }),
    });
  }
}
