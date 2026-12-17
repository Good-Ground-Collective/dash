import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeEventSource } from '#lib/live/__tests__/support/fake-event-source.ts';
import type { NeedsYouItem } from '#lib/needs-you/needs-you-contracts.ts';
import type { OpenQuestion } from '#lib/needs-you/needs-you-item-kinds.ts';
import { Wire } from '#lib/needs-you/__tests__/support/wire.ts';
import { Following } from '#lib/needs-you/__tests__/support/following.ts';
import { SampleNeedsYouItems } from '#lib/needs-you/__tests__/support/sample-needs-you-items.ts';

const newer = 'c0000000-0000-4000-8000-000000000002';
const older = 'c0000000-0000-4000-8000-000000000001';
const asking = SampleNeedsYouItems.question({
  id: 'aaaaaaaa-0000-4000-8000-000000000010',
  openedAt: '2026-11-27T12:20:00.000Z',
  questionIds: [newer, older],
});
const only = SampleNeedsYouItems.question({
  id: 'aaaaaaaa-0000-4000-8000-000000000011',
  openedAt: '2026-11-27T12:30:00.000Z',
  questionIds: [older],
});
const other = SampleNeedsYouItems.open({
  id: 'aaaaaaaa-0000-4000-8000-000000000001',
  openedAt: '2026-11-27T12:00:00.000Z',
});

class Cards {
  static of(item: typeof asking, questionId: string): OpenQuestion {
    const ask = item.asks.find((entry) => entry.questionId === questionId);
    if (ask === undefined) throw new Error('The sample item asks it');
    return { item, ask };
  }
}

describe('LiveNeedsYou answer', () => {
  it('sends the answers under the item and takes only that question off the list', async () => {
    const { feed, answers } = Following.of({ initial: [asking] });

    await feed.answer({
      question: Cards.of(asking, newer),
      answers: [{ selected: ['Table'] }],
    });

    expect(answers.sent).toEqual([
      {
        itemId: asking.id,
        questionId: newer,
        answers: [{ selected: ['Table'] }],
      },
    ]);
    expect(feed.items).toHaveLength(1);
    expect(feed.items[0]).toMatchObject({ asks: [{ questionId: older }] });
  });

  it('drops the item with its last open question', async () => {
    const { feed } = Following.of({ initial: [only, other] });

    await feed.answer({
      question: Cards.of(only, older),
      answers: [{ selected: ['Cards'] }],
    });

    expect(feed.items.map((item) => item.id)).toEqual([other.id]);
  });

  it('keeps the question listed and rejects when Mission Control refuses', async () => {
    const { feed, answers } = Following.of({ initial: [only] });
    answers.failure = new Error('offline');

    await expect(
      feed.answer({
        question: Cards.of(only, older),
        answers: [{ selected: ['Cards'] }],
      }),
    ).rejects.toThrow('offline');

    expect(feed.items).toEqual([only]);
  });
});

describe('LiveNeedsYou answer during a resync', () => {
  beforeEach(() => {
    FakeEventSource.INSTANCES = [];
    vi.stubGlobal('EventSource', FakeEventSource);
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('replays an answer accepted during the last read, so its question stays gone', async () => {
    const { feed, reads } = Following.of({ initial: [] });
    feed.start();
    reads.listOpen = async () => {
      const attempt = reads.calls;
      reads.calls += 1;
      if (attempt < 2) {
        FakeEventSource.latest().send({
          type: 'needs-you.opened',
          data: Wire.frame(other),
        });
      } else {
        await feed.answer({
          question: Cards.of(asking, newer),
          answers: [{ selected: ['Table'] }],
        });
      }
      return [asking];
    };

    FakeEventSource.latest().open();
    await Following.flush();

    expect(reads.calls).toBe(3);
    const listed = feed.items.find((item) => item.id === asking.id);
    expect(listed).toMatchObject({ asks: [{ questionId: older }] });
  });
});

const artifactId = 'd0000000-0000-4000-8000-000000000001';
const mockups = SampleNeedsYouItems.questionWithArtifacts({
  id: 'aaaaaaaa-0000-4000-8000-000000000020',
  openedAt: '2026-11-27T12:00:00.000Z',
  openComments: 2,
});

class OpenComments {
  static of(feed: { items: readonly NeedsYouItem[] }): number[] {
    return feed.items.flatMap((item) =>
      'asks' in item
        ? (item.asks ?? []).flatMap((ask) =>
            (ask.artifacts ?? []).map((artifact) => artifact.openComments),
          )
        : [],
    );
  }
}

describe('LiveNeedsYou artifact comments', () => {
  beforeEach(() => {
    FakeEventSource.INSTANCES = [];
    vi.stubGlobal('EventSource', FakeEventSource);
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('re-reads the open items when the comments of an artifact on an open question change', async () => {
    const { feed, reads } = Following.of({ initial: [mockups] });
    feed.start();
    reads.answers = [
      [
        SampleNeedsYouItems.questionWithArtifacts({
          id: mockups.id,
          openedAt: '2026-11-27T12:00:00.000Z',
          openComments: 3,
        }),
      ],
    ];

    FakeEventSource.latest().send({
      type: 'artifact.comments-changed',
      data: JSON.stringify({ artifactId }),
    });
    await Following.flush();

    expect(reads.calls).toBe(1);
    expect(OpenComments.of(feed)).toEqual([3]);
  });

  it('ignores comments on an artifact no open question has', async () => {
    const { feed, reads } = Following.of({ initial: [mockups] });
    feed.start();

    FakeEventSource.latest().send({
      type: 'artifact.comments-changed',
      data: JSON.stringify({
        artifactId: 'd0000000-0000-4000-8000-000000000099',
      }),
    });
    await Following.flush();

    expect(reads.calls).toBe(0);
    expect(OpenComments.of(feed)).toEqual([2]);
  });
});

describe('LiveNeedsYou new artifact version', () => {
  beforeEach(() => {
    FakeEventSource.INSTANCES = [];
    vi.stubGlobal('EventSource', FakeEventSource);
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('updates the same item in place when Mission Control announces the question again', () => {
    const { feed } = Following.of({ initial: [mockups] });
    feed.start();

    FakeEventSource.latest().send({
      type: 'needs-you.opened',
      data: Wire.frame(
        SampleNeedsYouItems.questionWithArtifacts({
          id: mockups.id,
          openedAt: '2026-11-27T12:00:00.000Z',
          version: 4,
          openComments: 0,
        }),
      ),
    });

    expect(feed.items).toHaveLength(1);
    expect(OpenComments.of(feed)).toEqual([0]);
  });
});

describe('LiveNeedsYou artifacts to look at', () => {
  const card = SampleNeedsYouItems.artifactToLookAt({
    id: 'aaaaaaaa-0000-4000-8000-000000000041',
    openedAt: '2026-11-27T12:05:00.000Z',
    artifactId: 'f0000000-0000-4000-8000-000000000009',
  });

  it('asks Mission Control to dismiss a card and drops it at once', async () => {
    const { feed, dismissals } = Following.of({ initial: [other, card] });

    await feed.dismissArtifactCard(card);

    expect(dismissals.artifactCardsRequested).toEqual([card.id]);
    expect(feed.items.map((item) => item.id)).toEqual([other.id]);
  });

  it('keeps the card listed and rejects when Mission Control refuses to dismiss it', async () => {
    const { feed, dismissals } = Following.of({ initial: [card] });
    dismissals.failure = new Error('Mission Control is down');

    await expect(feed.dismissArtifactCard(card)).rejects.toThrow(
      'Mission Control is down',
    );

    expect(feed.items).toEqual([card]);
  });
});

describe('LiveNeedsYou artifacts opened', () => {
  const card = SampleNeedsYouItems.artifactToLookAt({
    id: 'aaaaaaaa-0000-4000-8000-000000000041',
    openedAt: '2026-11-27T12:05:00.000Z',
    artifactId: 'f0000000-0000-4000-8000-000000000009',
  });

  it('marks an opened artifact as seen with a dismiss request, and its card goes away', async () => {
    const { feed, dismissals } = Following.of({ initial: [other, card] });

    await feed.artifactOpened({ artifactId: card.artifactId });

    expect(dismissals.artifactCardsRequested).toEqual([card.id]);
    expect(feed.items.map((item) => item.id)).toEqual([other.id]);
  });

  it('sends nothing when the opened artifact has no card', async () => {
    const { feed, dismissals } = Following.of({ initial: [other, card] });

    await feed.artifactOpened({
      artifactId: 'f0000000-0000-4000-8000-000000000010',
    });

    expect(dismissals.artifactCardsRequested).toEqual([]);
    expect(feed.items.map((item) => item.id)).toEqual([other.id, card.id]);
  });

  it('keeps the card and logs when marking the artifact as seen fails', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { feed, dismissals } = Following.of({ initial: [card] });
    dismissals.failure = new Error('Mission Control is down');

    await feed.artifactOpened({ artifactId: card.artifactId });

    expect(feed.items).toEqual([card]);
    expect(warn).toHaveBeenCalledWith(
      'Mission Control did not mark the artifact as seen: Error: Mission Control is down',
    );
  });
});

describe('LiveNeedsYou events of an unknown kind', () => {
  const card = SampleNeedsYouItems.artifactToLookAt({
    id: 'aaaaaaaa-0000-4000-8000-000000000041',
    openedAt: '2026-11-27T12:05:00.000Z',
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

  it('skips an event of an unknown kind and still applies the events around it', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { feed } = Following.of({ initial: [] });
    feed.start();

    FakeEventSource.latest().send({
      type: 'needs-you.opened',
      data: Wire.frame(other),
    });
    FakeEventSource.latest().send({
      type: 'needs-you.opened',
      data: JSON.stringify({ ...JSON.parse(Wire.frame(card)), kind: 'cake' }),
    });
    FakeEventSource.latest().send({
      type: 'needs-you.opened',
      data: Wire.frame(card),
    });

    expect(feed.items.map((item) => item.id)).toEqual([other.id, card.id]);
  });
});
