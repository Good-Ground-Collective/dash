import { describe, expect, it } from 'vitest';
import { ServicePushNotificationWorker } from '#lib/push/push-notification-worker.ts';
import type {
  PushWorkerClickEvent,
  PushWorkerEvents,
  PushWorkerOpenWindow,
  PushWorkerPushEvent,
  PushWorkerScope,
} from '#lib/push/push-worker-scope.ts';

type FakeEvent = PushWorkerPushEvent & PushWorkerClickEvent;
type Listener = (event: never) => void;

class FakeScope implements PushWorkerScope {
  readonly shown: {
    title: string;
    body: string;
    url: string;
    image?: string;
  }[] = [];
  readonly opened: string[] = [];
  readonly navigated: string[] = [];
  focused = 0;
  windows: PushWorkerOpenWindow[] = [];
  readonly location = { origin: 'https://dash.example.test' };
  readonly registration: PushWorkerScope['registration'] = {
    showNotification: async (title, options) => {
      const shown: (typeof this.shown)[number] = {
        title,
        body: options.body,
        url: options.data.url,
      };
      if (options.image !== undefined) {
        shown.image = options.image;
      }
      this.shown.push(shown);
    },
  };

  readonly clients: PushWorkerScope['clients'] = {
    claim: async () => undefined,
    matchAll: async () => this.windows,
    openWindow: async (url) => {
      this.opened.push(url);
      return { url };
    },
  };

  private readonly listeners = new Map<string, Listener>();

  openWindowAt(url: string, navigation: 'works' | 'refused'): void {
    this.windows.push({
      url,
      focus: async () => {
        this.focused += 1;
        return { url };
      },
      navigate: async (to) => {
        if (navigation === 'refused') throw new TypeError('not controlled');
        this.navigated.push(to);
        return { url: to };
      },
    });
  }

  async skipWaiting(): Promise<void> {}

  addEventListener<K extends keyof PushWorkerEvents>(
    type: K,
    listener: (event: PushWorkerEvents[K]) => void,
  ): void {
    this.listeners.set(type, listener);
  }

  async receive(payload: string | null): Promise<void> {
    await this.fire('push', {
      data: payload === null ? null : { text: () => payload },
      notification: { close: () => undefined, data: null },
    });
  }

  async click(data: { url: string } | null): Promise<void> {
    await this.fire('notificationclick', {
      data: null,
      notification: { close: () => undefined, data },
    });
  }

  private async fire(
    type: string,
    event: Omit<FakeEvent, 'waitUntil'>,
  ): Promise<void> {
    const waits: Promise<unknown>[] = [];
    // SAFETY: the listener under `type` was registered with an event type FakeEvent satisfies.
    const listener = this.listeners.get(type) as (event: FakeEvent) => void;
    listener({ ...event, waitUntil: (work) => waits.push(work) });
    await Promise.all(waits);
  }
}

const dashUrl = 'https://dash.example.test/';

describe('ServicePushNotificationWorker', () => {
  it('shows a notification for each push', async () => {
    const scope = new FakeScope();
    new ServicePushNotificationWorker({ scope }).listen();

    await scope.receive(
      JSON.stringify({ title: 'Ada', body: 'Which branch?', url: dashUrl }),
    );

    expect(scope.shown).toEqual([
      { title: 'Ada', body: 'Which branch?', url: dashUrl },
    ]);
  });

  it('passes the image of a push to the notification', async () => {
    const scope = new FakeScope();
    new ServicePushNotificationWorker({ scope }).listen();
    const image = 'https://artifacts.example.test/t/abc.png';

    await scope.receive(
      JSON.stringify({
        title: 'Ada',
        body: 'Which design?',
        url: dashUrl,
        image,
      }),
    );

    expect(scope.shown).toEqual([
      { title: 'Ada', body: 'Which design?', url: dashUrl, image },
    ]);
  });

  it('shows a generic notification for a push that is not a notification', async () => {
    const scope = new FakeScope();
    new ServicePushNotificationWorker({ scope }).listen();

    await scope.receive('not json');
    await scope.receive(null);

    const generic = {
      title: 'Dash',
      body: 'Something needs you',
      url: 'https://dash.example.test/?needsYou=open',
    };
    expect(scope.shown).toEqual([generic, generic]);
  });
});

describe('ServicePushNotificationWorker clicks', () => {
  it('focuses an open Dash window already on the item’s URL and navigates it again', async () => {
    const scope = new FakeScope();
    scope.openWindowAt(dashUrl, 'works');
    new ServicePushNotificationWorker({ scope }).listen();

    await scope.click({ url: dashUrl });

    expect(scope.focused).toBe(1);
    expect(scope.navigated).toEqual([dashUrl]);
    expect(scope.opened).toEqual([]);
  });

  it('prefers the window on the item’s page, which no longer names the workspace', async () => {
    const scope = new FakeScope();
    scope.openWindowAt('https://dash.example.test/settings', 'refused');
    scope.openWindowAt('https://dash.example.test/agents?session=s1', 'works');
    new ServicePushNotificationWorker({ scope }).listen();
    const url = 'https://dash.example.test/agents?session=s1&workspace=w1';

    await scope.click({ url });

    expect(scope.navigated).toEqual([url]);
    expect(scope.opened).toEqual([]);
  });

  it('focuses an open Dash window and moves it to the item’s URL', async () => {
    const scope = new FakeScope();
    scope.openWindowAt('https://dash.example.test/settings', 'works');
    new ServicePushNotificationWorker({ scope }).listen();

    await scope.click({ url: dashUrl });

    expect(scope.focused).toBe(1);
    expect(scope.navigated).toEqual([dashUrl]);
    expect(scope.opened).toEqual([]);
  });

  it('opens the item’s URL when the open window refuses to move', async () => {
    const scope = new FakeScope();
    scope.openWindowAt('https://dash.example.test/settings', 'refused');
    new ServicePushNotificationWorker({ scope }).listen();

    await scope.click({ url: dashUrl });

    expect(scope.opened).toEqual([dashUrl]);
  });

  it('opens the item’s URL when no Dash window is open', async () => {
    const scope = new FakeScope();
    new ServicePushNotificationWorker({ scope }).listen();

    await scope.click({ url: dashUrl });

    expect(scope.opened).toEqual([dashUrl]);
  });

  it('opens Dash itself when the notification carries no URL', async () => {
    const scope = new FakeScope();
    new ServicePushNotificationWorker({ scope }).listen();

    await scope.click(null);

    expect(scope.opened).toEqual(['https://dash.example.test/?needsYou=open']);
  });
});
