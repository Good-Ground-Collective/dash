import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  BenchMetricSample,
  BenchMetricSeries,
  BenchState,
} from '#lib/api/benches/bench-state-contracts.ts';
import { SampleBenches } from '#lib/benches/__tests__/support/sample-benches.ts';
import type { BenchOverview } from '#lib/benches/bench-overview.ts';
import { LiveBenches } from '#lib/benches/live-benches.ts';
import { FakeEventSource } from '#lib/live/__tests__/support/fake-event-source.ts';
import { BrowserLiveEventStream } from '#lib/live/browser-live-event-stream.ts';

class Reads {
  listings: (BenchState[] | Error)[] = [];
  samples = new Map<string, BenchMetricSample[]>();
  /** When set, each metrics read waits here until the test answers it. */
  deferred: ((samples: BenchMetricSample[]) => void)[] | null = null;

  list = async (): Promise<BenchState[]> => {
    const answer = this.listings.shift() ?? [];
    if (answer instanceof Error) throw answer;
    return answer;
  };

  metrics = async (props: { benchId: string }): Promise<BenchMetricSeries> => {
    const samples =
      this.deferred === null
        ? (this.samples.get(props.benchId) ?? [])
        : await new Promise<BenchMetricSample[]>((resolve) => {
            this.deferred?.push(resolve);
          });
    return {
      benchId: props.benchId,
      from: '2026-11-30T11:50:00.000Z',
      to: '2026-11-30T12:00:00.000Z',
      samples,
      rollups: [],
    };
  };
}

class Following {
  static async flush(): Promise<void> {
    await vi.advanceTimersByTimeAsync(0);
  }

  static of(props: { initial: BenchOverview[]; benchId?: string }) {
    const reads = new Reads();
    const feed = new LiveBenches({
      initial: props.initial,
      loaded: true,
      stream: new BrowserLiveEventStream({
        baseUrl: 'https://api.example.test',
      }),
      reads,
      benchId: props.benchId,
    });
    return { feed, reads };
  }

  static send(state: BenchState): void {
    FakeEventSource.latest().send({
      type: 'bench.updated',
      data: SampleBenches.wire(state),
    });
  }
}

const { overview } = SampleBenches;

beforeEach(() => {
  FakeEventSource.INSTANCES = [];
  vi.stubGlobal('EventSource', FakeEventSource);
  vi.useFakeTimers();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('LiveBenches events', () => {
  it('starts with what the page rendered', () => {
    const { feed } = Following.of({ initial: [overview('mac')] });

    expect(feed.benches.map((bench) => bench.state.benchId)).toEqual(['mac']);
    expect(feed.loaded).toBe(true);
  });

  it('replaces a bench’s state from bench.updated and reads its newest sample', async () => {
    const { feed, reads } = Following.of({ initial: [overview('mac')] });
    reads.samples.set('mac', [SampleBenches.sample({ cpuPercent: 91 })]);
    feed.start();

    Following.send(
      SampleBenches.state('mac', {
        lastReportedAt: '2026-11-30T12:00:30.000Z',
      }),
    );
    await Following.flush();

    const [held] = feed.benches;
    expect(held?.state.lastReportedAt).toBe('2026-11-30T12:00:30.000Z');
    expect(held?.latest?.cpuPercent).toBe(91);
  });

  it('adds a bench it has not seen', () => {
    const { feed } = Following.of({ initial: [overview('mac')] });
    feed.start();

    Following.send(SampleBenches.state('linux'));

    expect(feed.benches.map((bench) => bench.state.benchId)).toEqual([
      'mac',
      'linux',
    ]);
  });

  it('keeps the newer state when an older one arrives', () => {
    const { feed } = Following.of({ initial: [overview('mac')] });
    feed.start();

    Following.send(
      SampleBenches.state('mac', {
        lastReportedAt: '2026-11-30T11:00:00.000Z',
      }),
    );

    expect(feed.benches[0]?.state.lastReportedAt).toBe(
      '2026-11-30T12:00:00.000Z',
    );
  });
});

describe('LiveBenches overlapping sample reads', () => {
  it('keeps a newer sample when an older read resolves after it', async () => {
    const { feed, reads } = Following.of({ initial: [overview('mac')] });
    reads.deferred = [];
    feed.start();

    Following.send(SampleBenches.state('mac'));
    Following.send(SampleBenches.state('mac'));
    await Following.flush();
    const [first, second] = reads.deferred;
    second?.([
      SampleBenches.sample({
        sampledAt: '2026-11-30T12:00:30.000Z',
        cpuPercent: 70,
      }),
    ]);
    await Following.flush();
    first?.([
      SampleBenches.sample({
        sampledAt: '2026-11-30T12:00:10.000Z',
        cpuPercent: 10,
      }),
    ]);
    await Following.flush();

    expect(feed.benches[0]?.latest?.cpuPercent).toBe(70);
  });
});

describe('LiveBenches scope and resync', () => {
  it('follows only its own bench when it was given one', () => {
    const { feed } = Following.of({
      initial: [overview('mac')],
      benchId: 'mac',
    });
    feed.start();

    Following.send(SampleBenches.state('linux'));

    expect(feed.benches.map((bench) => bench.state.benchId)).toEqual(['mac']);
  });

  it('drops a payload that is not a bench’s state', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { feed } = Following.of({ initial: [overview('mac')] });
    feed.start();

    FakeEventSource.latest().send({
      type: 'bench.updated',
      data: '{"benchId":"x"}',
    });

    expect(feed.benches).toHaveLength(1);
  });

  it('reads the benches again when the connection opens, and keeps what it had when that fails', async () => {
    const { feed, reads } = Following.of({ initial: [overview('mac')] });
    reads.listings = [
      [SampleBenches.state('mac'), SampleBenches.state('linux')],
      new Error('down'),
    ];
    feed.start();

    FakeEventSource.latest().open();
    await Following.flush();
    expect(feed.benches).toHaveLength(2);

    FakeEventSource.latest().open();
    await Following.flush();
    expect(feed.benches).toHaveLength(2);
  });
});
