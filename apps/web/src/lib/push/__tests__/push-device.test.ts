import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  BrowserPushDevice,
  pushReadyTimeoutMs,
} from '#lib/push/push-device.ts';
import { PushUnsupportedError } from '#lib/push/push-errors.ts';

interface FakeBrowser {
  userAgent?: string;
  platform?: string;
  maxTouchPoints?: number;
  standalone?: boolean;
  navigatorStandalone?: boolean;
  pushManager?: boolean;
  permission?: PermissionState;
  ready?: Promise<unknown>;
}

const chrome =
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/130.0 Safari/537.36';
const iPhone =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Safari/604.1';
const mac =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Safari/605.1.15';

class StubbedBrowser {
  static install(props: FakeBrowser): void {
    const navigator = {
      userAgent: props.userAgent ?? chrome,
      platform: props.platform ?? 'Linux x86_64',
      maxTouchPoints: props.maxTouchPoints ?? 0,
      serviceWorker: { ready: props.ready ?? new Promise(() => undefined) },
      permissions: {
        query: async () => ({ state: props.permission ?? 'prompt' }),
      },
    };
    if (props.navigatorStandalone !== undefined) {
      vi.stubGlobal('navigator', {
        ...navigator,
        standalone: props.navigatorStandalone,
      });
    } else {
      vi.stubGlobal('navigator', navigator);
    }

    const window = {
      matchMedia: () => ({ matches: props.standalone ?? false }),
      Notification: {},
    };
    if (props.pushManager === false) {
      vi.stubGlobal('window', window);
    } else {
      vi.stubGlobal('window', { ...window, PushManager: class {} });
    }
    vi.stubGlobal('Notification', { permission: 'default' });
  }
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('BrowserPushDevice.availability', () => {
  it('needs the home screen on an iPhone outside the installed app', async () => {
    StubbedBrowser.install({ userAgent: iPhone, platform: 'iPhone' });

    expect(await new BrowserPushDevice().availability()).toBe(
      'needs-home-screen',
    );
  });

  it('needs the home screen on a Mac that reports touch, like an iPad', async () => {
    StubbedBrowser.install({
      userAgent: mac,
      platform: 'MacIntel',
      maxTouchPoints: 5,
    });

    expect(await new BrowserPushDevice().availability()).toBe(
      'needs-home-screen',
    );
  });

  it('is ready on an iPhone running from the home screen', async () => {
    StubbedBrowser.install({
      userAgent: iPhone,
      platform: 'iPhone',
      standalone: true,
    });

    expect(await new BrowserPushDevice().availability()).toBe('ready');
  });

  it('is ready on an iPhone whose navigator says it is standalone', async () => {
    StubbedBrowser.install({
      userAgent: iPhone,
      platform: 'iPhone',
      navigatorStandalone: true,
    });

    expect(await new BrowserPushDevice().availability()).toBe('ready');
  });

  it('is unsupported without a PushManager', async () => {
    StubbedBrowser.install({ pushManager: false });

    expect(await new BrowserPushDevice().availability()).toBe('unsupported');
  });

  it('is blocked when the person denied notifications', async () => {
    StubbedBrowser.install({ permission: 'denied' });

    expect(await new BrowserPushDevice().availability()).toBe('blocked');
  });

  it('is ready when permission has not been asked yet', async () => {
    StubbedBrowser.install({ permission: 'prompt' });

    expect(await new BrowserPushDevice().availability()).toBe('ready');
  });
});

describe('BrowserPushDevice.subscription', () => {
  it('gives up with PushUnsupportedError when the service worker never becomes ready', async () => {
    vi.useFakeTimers();
    StubbedBrowser.install({ ready: new Promise(() => undefined) });

    const outcome = new BrowserPushDevice().subscription().then(
      () => null,
      (cause: unknown) => cause,
    );
    await vi.advanceTimersByTimeAsync(pushReadyTimeoutMs);

    expect(await outcome).toBeInstanceOf(PushUnsupportedError);
  });

  it('reads the subscription once the service worker is ready', async () => {
    StubbedBrowser.install({
      ready: Promise.resolve({
        pushManager: { getSubscription: async () => null },
      }),
    });

    expect(await new BrowserPushDevice().subscription()).toBeNull();
  });
});
