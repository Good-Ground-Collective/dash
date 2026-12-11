import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BrowserLiveEventStream } from '#lib/live/browser-live-event-stream.ts';
import { FakeEventSource } from '#lib/live/__tests__/support/fake-event-source.ts';
import { HttpNeedsYou } from '#lib/needs-you/http-needs-you.ts';
import { LiveNeedsYou } from '#lib/needs-you/live-needs-you.ts';
import type { NeedsYouItem } from '#lib/needs-you/needs-you-contracts.ts';
import { Following } from '#lib/needs-you/__tests__/support/following.ts';
import { Wire } from '#lib/needs-you/__tests__/support/wire.ts';
import { SampleNeedsYouItems } from '#lib/needs-you/__tests__/support/sample-needs-you-items.ts';

const first = SampleNeedsYouItems.open({
  id: 'aaaaaaaa-0000-4000-8000-000000000001',
  openedAt: '2026-11-27T12:00:00.000Z',
});
const second = SampleNeedsYouItems.open({
  id: 'aaaaaaaa-0000-4000-8000-000000000002',
  openedAt: '2026-11-27T12:10:00.000Z',
});

beforeEach(() => {
  FakeEventSource.INSTANCES = [];
  vi.stubGlobal('EventSource', FakeEventSource);
  vi.useFakeTimers();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('LiveNeedsYou', () => {
  it('starts with what the page rendered', () => {
    const { feed } = Following.of({ initial: [first] });

    expect(feed.items).toEqual([first]);
  });

  it('adds an item when it opens and removes it when it resolves, with the list following', () => {
    const { feed } = Following.of({ initial: [] });
    feed.start();

    FakeEventSource.latest().send({
      type: 'needs-you.opened',
      data: Wire.frame(first),
    });
    FakeEventSource.latest().send({
      type: 'needs-you.opened',
      data: Wire.frame(second),
    });
    expect(feed.items.map((item) => item.id)).toEqual([second.id, first.id]);

    FakeEventSource.latest().send({
      type: 'needs-you.resolved',
      data: Wire.frame(SampleNeedsYouItems.resolved(second)),
    });
    expect(feed.items.map((item) => item.id)).toEqual([first.id]);
  });

  it('ignores an event that is not an item', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { feed } = Following.of({ initial: [first] });
    feed.start();

    FakeEventSource.latest().send({
      type: 'needs-you.opened',
      data: '{"id":"x"}',
    });
    FakeEventSource.latest().send({ type: 'needs-you.resolved', data: 'nope' });

    expect(feed.items).toEqual([first]);
  });

  it('stops following and closes the connection when stopped', () => {
    const { feed } = Following.of({ initial: [] });
    const stop = feed.start();
    const open = FakeEventSource.latest();

    stop();
    open.send({ type: 'needs-you.opened', data: Wire.frame(first) });

    expect(feed.items).toHaveLength(0);
    expect(open.readyState).toBe(FakeEventSource.CLOSED);
  });
});

describe('LiveNeedsYou dismiss', () => {
  const lost = SampleNeedsYouItems.stopped({
    id: 'aaaaaaaa-0000-4000-8000-000000000003',
    openedAt: '2026-11-27T12:05:00.000Z',
  });

  it('offers a lost session’s item, asks Mission Control to dismiss it, and drops it at once', async () => {
    const { feed, dismissals } = Following.of({ initial: [first, lost] });

    expect(feed.lostSession(lost)).toEqual(lost);

    await feed.dismiss(lost);

    expect(feed.lostSession(lost)).toBeNull();
    expect(dismissals.requested).toEqual([lost.id]);
    expect(feed.items.map((item) => item.id)).toEqual([first.id]);
  });

  it('drops a request the agent waits on at once and lowers the list', async () => {
    const { feed, dismissals } = Following.of({ initial: [first, lost] });

    await feed.dismiss(first);

    expect(dismissals.requested).toEqual([first.id]);
    expect(feed.items.map((item) => item.id)).toEqual([lost.id]);
  });

  it('keeps the item listed and rejects when Mission Control refuses', async () => {
    const { feed, dismissals } = Following.of({ initial: [first, lost] });
    dismissals.failure = new Error('Mission Control is down');

    await expect(feed.dismiss(lost)).rejects.toThrow('Mission Control is down');

    expect(feed.items.map((item) => item.id)).toEqual([lost.id, first.id]);
  });

  it('is not undone by the live event that follows the dismissal', async () => {
    const { feed } = Following.of({ initial: [lost] });
    feed.start();
    await feed.dismiss(lost);

    FakeEventSource.latest().send({
      type: 'needs-you.resolved',
      data: Wire.frame(SampleNeedsYouItems.resolved(lost)),
    });

    expect(feed.items).toEqual([]);
  });
});

describe('LiveNeedsYou resync', () => {
  it('re-reads the open items when the connection opens and again when it reconnects', async () => {
    const { feed, reads } = Following.of({ initial: [] });
    feed.start();
    reads.answers = [[first], [first, second]];

    FakeEventSource.latest().open();
    await Following.flush();
    expect(feed.items).toEqual([first]);

    FakeEventSource.latest().dropAndRetry();
    FakeEventSource.latest().open();
    await Following.flush();
    expect(feed.items.map((item) => item.id)).toEqual([second.id, first.id]);
    expect(reads.calls).toBe(2);
  });

  it('drops an item that resolved while the connection was down', async () => {
    const { feed, reads } = Following.of({ initial: [first] });
    feed.start();
    reads.answers = [[]];

    FakeEventSource.latest().open();
    await Following.flush();

    expect(feed.items).toHaveLength(0);
  });

  it('keeps the list when the re-read fails', async () => {
    const { feed, reads } = Following.of({ initial: [first] });
    feed.start();
    reads.listOpen = vi.fn().mockRejectedValue(new Error('down'));

    FakeEventSource.latest().open();
    await Following.flush();

    expect(feed.items).toEqual([first]);
  });

  it('reads again when an event lands while the read is in flight', async () => {
    const { feed, reads } = Following.of({ initial: [first] });
    feed.start();
    let release: (items: NeedsYouItem[]) => void = () => undefined;
    const staleRead = new Promise<NeedsYouItem[]>((resolve) => {
      release = resolve;
    });
    reads.listOpen = async () => {
      reads.calls += 1;
      return reads.calls === 1 ? staleRead : [];
    };

    FakeEventSource.latest().open();
    FakeEventSource.latest().send({
      type: 'needs-you.resolved',
      data: Wire.frame(SampleNeedsYouItems.resolved(first)),
    });
    release([first]);
    await Following.flush();

    expect(feed.items).toHaveLength(0);
    expect(reads.calls).toBe(2);
  });
});

describe('LiveNeedsYou resync transport', () => {
  it('only requests open Needs you items when the connection opens and reconnects', async () => {
    const fetcher = vi.fn(async (_input: RequestInfo | URL) =>
      Response.json({ items: [first] }),
    );
    vi.stubGlobal('fetch', fetcher);
    const baseUrl = 'https://api.example.test';
    const feed = new LiveNeedsYou({
      initial: [],
      stream: new BrowserLiveEventStream({ baseUrl }),
      reads: HttpNeedsYou.inBrowser({ baseUrl }),
      dismissals: HttpNeedsYou.inBrowser({ baseUrl }),
      answers: HttpNeedsYou.inBrowser({ baseUrl }),
    });
    const stop = feed.start();

    FakeEventSource.latest().open();
    await Following.flush();
    expect(feed.items).toEqual([first]);

    FakeEventSource.latest().dropAndRetry();
    FakeEventSource.latest().open();
    await Following.flush();

    expect(fetcher.mock.calls.map(([url]) => String(url))).toEqual([
      `${baseUrl}/api/needs-you`,
      `${baseUrl}/api/needs-you`,
    ]);
    stop();
  });
});

describe('LiveNeedsYou resync under a busy stream', () => {
  it('applies the final read and replays the events that landed during it', async () => {
    const third = SampleNeedsYouItems.open({
      id: 'aaaaaaaa-0000-4000-8000-000000000003',
      openedAt: '2026-11-27T12:20:00.000Z',
    });
    const fourth = SampleNeedsYouItems.open({
      id: 'aaaaaaaa-0000-4000-8000-000000000004',
      openedAt: '2026-11-27T12:05:00.000Z',
    });
    const { feed, reads } = Following.of({ initial: [] });
    feed.start();
    const reading = [[first], [first, second], [first, second, fourth]];
    const during = [
      [{ type: 'needs-you.opened', data: Wire.frame(second) }],
      [{ type: 'needs-you.opened', data: Wire.frame(second) }],
      [
        { type: 'needs-you.opened', data: Wire.frame(third) },
        {
          type: 'needs-you.resolved',
          data: Wire.frame(SampleNeedsYouItems.resolved(first)),
        },
      ],
    ];
    reads.listOpen = async () => {
      const answer = reading[reads.calls] ?? [];
      const events = during[reads.calls] ?? [];
      reads.calls += 1;
      for (const event of events) FakeEventSource.latest().send(event);
      return answer;
    };

    FakeEventSource.latest().open();
    await Following.flush();

    expect(reads.calls).toBe(3);
    expect(feed.items.map((item) => item.id)).toEqual([
      third.id,
      second.id,
      fourth.id,
    ]);
  });
});

describe('LiveNeedsYou reset', () => {
  it('reads again instead of overwriting a live event with an older snapshot', async () => {
    const { feed, reads } = Following.of({ initial: [] });
    feed.start();
    FakeEventSource.latest().send({
      type: 'needs-you.opened',
      data: Wire.frame(first),
    });
    reads.answers = [[first]];

    feed.reset({ items: [] });
    expect(feed.items).toEqual([first]);
    await Following.flush();

    expect(reads.calls).toBe(1);
    expect(feed.items).toEqual([first]);
  });

  it('applies a snapshot again once the list has been read since the last event', async () => {
    const { feed, reads } = Following.of({ initial: [] });
    feed.start();
    FakeEventSource.latest().send({
      type: 'needs-you.opened',
      data: Wire.frame(first),
    });
    reads.answers = [[first]];
    feed.reset({ items: [] });
    await Following.flush();

    feed.reset({ items: [second] });

    expect(feed.items).toEqual([second]);
    expect(reads.calls).toBe(1);
  });

  it('replaces the list when the server renders a new one', () => {
    const { feed } = Following.of({ initial: [first] });

    feed.reset({ items: [second] });

    expect(feed.items).toEqual([second]);
  });

  it('keeps the list when the server skipped the read on a client navigation', async () => {
    const { feed, reads } = Following.of({ initial: [first] });

    feed.reset({ items: null });
    await Following.flush();

    expect(feed.items).toEqual([first]);
    expect(reads.calls).toBe(0);
  });
});

describe('LiveNeedsYou where', () => {
  const elsewhere = { ...first, where: null };

  it('says where an item’s agent runs from the item itself', () => {
    const { feed } = Following.of({ initial: [first] });

    expect(feed.where(first)).toBe('claude-code on studio-mini');
  });

  it('says nothing when the item has no where', () => {
    const { feed } = Following.of({ initial: [elsewhere] });

    expect(feed.where(elsewhere)).toBeNull();
  });

  it('knows where an item opened by an event runs from the event itself', () => {
    const { feed } = Following.of({ initial: [] });
    const eventItem = {
      ...first,
      where: {
        harness: 'codex',
        machine: 'event-machine',
        benchId: 'event-bench',
        reporterName: 'event-reporter',
        hue: 'rose' as const,
      },
    };
    feed.start();

    FakeEventSource.latest().send({
      type: 'needs-you.opened',
      data: Wire.frame(eventItem),
    });

    expect(feed.items[0]).toMatchObject({ where: eventItem.where });
    expect(feed.where(feed.items[0]!)).toBe('codex on event-machine');
  });
});
