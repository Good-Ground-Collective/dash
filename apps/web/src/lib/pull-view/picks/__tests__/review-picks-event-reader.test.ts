import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReviewPicksReadyEvent } from '#lib/api/review-picks/review-picks-contracts.ts';
import { FakeEventSource } from '#lib/live/__tests__/support/fake-event-source.ts';
import { BrowserLiveEventStream } from '#lib/live/browser-live-event-stream.ts';
import { ReviewPicksEventReader } from '#lib/pull-view/picks/review-picks-event-reader.ts';

class Followed {
  readonly events: ReviewPicksReadyEvent[] = [];

  constructor() {
    new BrowserLiveEventStream({
      baseUrl: 'https://api.example.test',
    }).subscribe({
      definition: ReviewPicksEventReader.READY,
      onEvent: (event) => this.events.push(event),
    });
  }

  static send(frame: { type: string; data: string }): void {
    FakeEventSource.latest().send(frame);
  }
}

beforeEach(() => {
  FakeEventSource.INSTANCES = [];
  vi.stubGlobal('EventSource', FakeEventSource);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('ReviewPicksEventReader', () => {
  it('reads a ready frame whatever the outcome', () => {
    const followed = new Followed();

    Followed.send({
      type: 'review-picks.ready',
      data: JSON.stringify({ pullRequestNodeId: 'PR_1', outcome: 'failed' }),
    });

    expect(followed.events).toEqual([
      { pullRequestNodeId: 'PR_1', outcome: 'failed' },
    ]);
  });

  it('drops frames that are not JSON, break the contract, or are another event', () => {
    const followed = new Followed();

    for (const frame of [
      { type: 'review-picks.ready', data: 'not json' },
      {
        type: 'review-picks.ready',
        data: JSON.stringify({ pullRequestNodeId: 'PR_1', outcome: 'dreamt' }),
      },
      { type: 'review-picks.ready', data: '{}' },
      { type: 'briefing.ready', data: '{}' },
    ]) {
      Followed.send(frame);
    }

    expect(followed.events).toEqual([]);
  });
});
