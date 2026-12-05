import { describe, expect, it } from 'vitest';
import type { OpenQuestion } from '#lib/needs-you/needs-you-item-kinds.ts';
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
