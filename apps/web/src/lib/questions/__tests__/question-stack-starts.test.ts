import { describe, expect, it } from 'vitest';
import { SampleNeedsYouItems } from '#lib/needs-you/__tests__/support/sample-needs-you-items.ts';
import type { OpenQuestion } from '#lib/needs-you/needs-you-item-kinds.ts';
import { QuestionStackStarts } from '#lib/questions/question-stack-starts.ts';

const first = 'c0000000-0000-4000-8000-000000000001';
const second = 'c0000000-0000-4000-8000-000000000002';
const other = 'c0000000-0000-4000-8000-000000000003';

class Cards {
  /** Two questions on one item, then one on another. */
  static sample(): OpenQuestion[] {
    const shared = SampleNeedsYouItems.question({
      id: 'aaaaaaaa-0000-4000-8000-000000000001',
      openedAt: '2026-12-04T11:56:00.000Z',
      questionIds: [first, second],
    });
    const alone = SampleNeedsYouItems.question({
      id: 'aaaaaaaa-0000-4000-8000-000000000002',
      openedAt: '2026-12-04T11:50:00.000Z',
      questionIds: [other],
    });
    return [shared, alone].flatMap((item) =>
      item.asks.map((ask) => ({ item, ask })),
    );
  }
}

describe('QuestionStackStarts', () => {
  it('opens at the card of the question named, even when another question shares its item', () => {
    const cards = Cards.sample();

    const card = QuestionStackStarts.cardOf({
      cards,
      start: { questionId: second },
    });

    expect(card?.ask.questionId).toBe(second);
  });

  it('opens at the first card of an item named without a question', () => {
    const cards = Cards.sample();

    const card = QuestionStackStarts.cardOf({
      cards,
      start: { itemId: 'aaaaaaaa-0000-4000-8000-000000000001' },
    });

    expect(card?.ask.questionId).toBe(first);
  });

  it('opens at the first card when nothing is named or what is named is gone', () => {
    const cards = Cards.sample();

    expect(
      QuestionStackStarts.cardOf({ cards, start: null })?.ask.questionId,
    ).toBe(first);
    expect(
      QuestionStackStarts.cardOf({
        cards,
        start: { questionId: 'c0000000-0000-4000-8000-0000000000ff' },
      })?.ask.questionId,
    ).toBe(first);
    expect(QuestionStackStarts.cardOf({ cards: [], start: null })).toBe(
      undefined,
    );
  });
});
