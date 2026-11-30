import {
  type BrowserSubscription,
  browserSubscriptionSchema,
} from '#lib/push/push-contracts.ts';
import {
  PushPermissionDeniedError,
  PushUnsupportedError,
} from '#lib/push/push-errors.ts';
import { VapidKey } from '#lib/push/vapid-key.ts';

/**
 * Whether this browser can be asked to receive notifications. iOS delivers web push only to a
 * site on the home screen, so there the answer is `needs-home-screen` until Dash is installed.
 */
export type PushAvailability =
  'ready' | 'unsupported' | 'needs-home-screen' | 'blocked';

/** The browser this page runs in, as a place notifications can be delivered to. */
export interface PushDevice {
  availability(): Promise<PushAvailability>;
  /** This browser's current subscription, or `null` while it has none. */
  subscription(): Promise<BrowserSubscription | null>;
  /** Asks permission when it hasn't been given, then subscribes with `publicKey`. Rejects with `PushPermissionDeniedError` when the person declines. */
  subscribe(props: { publicKey: string }): Promise<BrowserSubscription>;
  /** Drops this browser's subscription, if it has one. */
  unsubscribe(): Promise<void>;
}

/** How long to wait for the service worker to become ready before concluding there is none. */
export const pushReadyTimeoutMs = 10_000;

/** The browser's service worker registration, Notification permission and `PushManager`. */
export class BrowserPushDevice implements PushDevice {
  async availability(): Promise<PushAvailability> {
    if (BrowserPushDevice.isIosOutsideHomeScreen()) return 'needs-home-screen';
    if (!BrowserPushDevice.canPush()) return 'unsupported';
    if ((await BrowserPushDevice.permission()) === 'denied') return 'blocked';
    return 'ready';
  }

  async subscription(): Promise<BrowserSubscription | null> {
    const registration = await this.registration();
    const existing = await registration.pushManager.getSubscription();
    return existing === null
      ? null
      : browserSubscriptionSchema.parse(existing.toJSON());
  }

  async subscribe(props: { publicKey: string }): Promise<BrowserSubscription> {
    if ((await BrowserPushDevice.permission()) !== 'granted') {
      const answer = await Notification.requestPermission();
      if (answer !== 'granted') throw new PushPermissionDeniedError();
    }

    const registration = await this.registration();
    const created = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: VapidKey.toBytes(props.publicKey),
    });
    return browserSubscriptionSchema.parse(created.toJSON());
  }

  async unsubscribe(): Promise<void> {
    const registration = await this.registration();
    const existing = await registration.pushManager.getSubscription();
    await existing?.unsubscribe();
  }

  private async registration(): Promise<ServiceWorkerRegistration> {
    if (!BrowserPushDevice.canPush()) throw new PushUnsupportedError();
    return BrowserPushDevice.withinReadyTimeout(navigator.serviceWorker.ready);
  }

  /** `serviceWorker.ready` never settles when registration fails or is disabled, so give up waiting. */
  private static async withinReadyTimeout<T>(ready: Promise<T>): Promise<T> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const expired = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(
        () => reject(new PushUnsupportedError()),
        pushReadyTimeoutMs,
      );
    });
    try {
      return await Promise.race([ready, expired]);
    } finally {
      clearTimeout(timer);
    }
  }

  private static async permission(): Promise<PermissionState> {
    try {
      const status = await navigator.permissions.query({
        name: 'notifications',
      });
      return status.state;
    } catch {
      return Notification.permission === 'default'
        ? 'prompt'
        : Notification.permission;
    }
  }

  private static canPush(): boolean {
    return (
      'serviceWorker' in navigator &&
      'PushManager' in window &&
      'Notification' in window
    );
  }

  private static isIosOutsideHomeScreen(): boolean {
    const touchMac =
      navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1;
    const ios = /iPad|iPhone|iPod/u.test(navigator.userAgent) || touchMac;
    const installed =
      window.matchMedia('(display-mode: standalone)').matches ||
      ('standalone' in navigator && navigator.standalone === true);
    return ios && !installed;
  }
}
