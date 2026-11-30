import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BrowserLiveEventStream } from '#lib/live/browser-live-event-stream.ts';
import { FakeEventSource } from '#lib/live/__tests__/support/fake-event-source.ts';
import { LiveObjectivesRefresh } from '#lib/objectives/live-objectives-refresh.ts';

class Following {
  static async flush(): Promise<void> {
    await vi.advanceTimersByTimeAsync(0);
  }

  static synced(): void {
    FakeEventSource.latest().send({
      type: 'objectives.synced',
      data: JSON.stringify({ connectionId: 'acme' }),
    });
  }

  static start(refresh: () => Promise<void>): () => void {
    const stop = new LiveObjectivesRefresh({
      stream: new BrowserLiveEventStream({
        baseUrl: 'https://api.example.test',
        reconnectDelayMs: 1000,
      }),
      refresh,
    }).start();
    FakeEventSource.latest().open();
    return stop;
  }
}

beforeEach(() => {
  FakeEventSource.INSTANCES = [];
  vi.stubGlobal('EventSource', FakeEventSource);
  vi.useFakeTimers();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('LiveObjectivesRefresh', () => {
  it('loads the page again when objectives are stored', async () => {
    const refresh = vi.fn(async () => undefined);
    Following.start(refresh);

    Following.synced();
    await Following.flush();

    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it('does not load the page when the stream first opens', async () => {
    const refresh = vi.fn(async () => undefined);
    Following.start(refresh);
    await Following.flush();

    expect(refresh).not.toHaveBeenCalled();
  });

  it('loads the page again once the stream reopens after a drop', async () => {
    const refresh = vi.fn(async () => undefined);
    Following.start(refresh);

    FakeEventSource.latest().dropAndRetry();
    FakeEventSource.latest().open();
    await Following.flush();

    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it('asks for one more load, not one each, for events that land during a load', async () => {
    const release: (() => void)[] = [];
    const refresh = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          release.push(resolve);
        }),
    );
    Following.start(refresh);

    Following.synced();
    Following.synced();
    Following.synced();
    release.shift()?.();
    await Following.flush();
    release.shift()?.();
    await Following.flush();

    expect(refresh).toHaveBeenCalledTimes(2);
  });

  it('stops following once stopped', async () => {
    const refresh = vi.fn(async () => undefined);
    const stop = Following.start(refresh);

    stop();
    Following.synced();
    await Following.flush();

    expect(refresh).not.toHaveBeenCalled();
  });
});
