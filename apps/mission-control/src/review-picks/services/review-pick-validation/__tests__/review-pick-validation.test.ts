import { describe, expect, it } from 'vitest';

import { ReviewPickDiffs } from '#src/review-picks/__tests__/support/review-pick-diffs.ts';
import { ReviewPickInput } from '#src/review-picks/services/review-pick-input/review-pick-input.ts';
import { ReviewPickValidation } from '#src/review-picks/services/review-pick-validation/review-pick-validation.ts';

const pull = { title: 'Tidy the cart', repository: 'acme-labs/storefront' };

class Picks {
  static manyHunks(count: number) {
    return ReviewPickInput.from({
      pull,
      diff: ReviewPickDiffs.diff([
        ReviewPickDiffs.file(
          'src/cart.ts',
          Array.from({ length: count }, (_, index) =>
            ReviewPickDiffs.hunk({
              path: 'src/cart.ts',
              newStart: index * 10 + 1,
            }),
          ),
        ),
      ]),
      maxBytes: 120_000,
    });
  }

  static answer(...picks: [string, string][]) {
    return { picks: picks.map(([ref, reason]) => ({ ref, reason })) };
  }
}

describe('ReviewPickValidation', () => {
  it('builds each pick from the hunk its ref names', () => {
    const { refs } = ReviewPickInput.from({
      pull,
      diff: ReviewPickDiffs.twoFiles(),
      maxBytes: 120_000,
    });

    const { picks, dropped } = ReviewPickValidation.keep({
      answer: Picks.answer([
        'h3',
        '  Moves the charge before the stock check.  ',
      ]),
      refs,
    });

    expect(dropped).toBe(0);
    expect(picks).toEqual([
      {
        path: 'src/checkout.ts',
        hunkId: 'src/checkout.ts@-5,1+5,1',
        header: '@@ -5,1 +5,1 @@',
        newStart: 5,
        newEnd: 5,
        reason: 'Moves the charge before the stock check.',
        lines: [{ kind: 'added', text: 'const total = 0;' }],
        moreLines: 0,
      },
    ]);
  });

  it('ends a hunk with no new lines on its start line', () => {
    const { refs } = ReviewPickInput.from({
      pull,
      diff: ReviewPickDiffs.diff([
        ReviewPickDiffs.file('src/cart.ts', [
          ReviewPickDiffs.hunk({ newStart: 12, newLines: 0 }),
          ReviewPickDiffs.hunk({ newStart: 30, newLines: 7 }),
        ]),
      ]),
      maxBytes: 120_000,
    });

    const { picks } = ReviewPickValidation.keep({
      answer: Picks.answer(['h1', 'Removes a guard.'], ['h2', 'Rewrites it.']),
      refs,
    });

    expect(picks.map(({ newStart, newEnd }) => [newStart, newEnd])).toEqual([
      [12, 12],
      [30, 36],
    ]);
  });
});

describe('ReviewPickValidation refs', () => {
  it('drops an unknown ref and a repeated one and counts them', () => {
    const { refs } = Picks.manyHunks(3);

    const { picks, dropped } = ReviewPickValidation.keep({
      answer: Picks.answer(
        ['h1', 'First.'],
        ['h9', 'No such hunk.'],
        ['h1', 'Again.'],
        ['h2', 'Second.'],
      ),
      refs,
    });

    expect(picks.map(({ reason }) => reason)).toEqual(['First.', 'Second.']);
    expect(dropped).toBe(2);
  });
});

describe('ReviewPickValidation limits', () => {
  it('cuts a reason to 160 characters', () => {
    const { refs } = Picks.manyHunks(1);

    const { picks } = ReviewPickValidation.keep({
      answer: Picks.answer(['h1', 'x'.repeat(400)]),
      refs,
    });

    expect(picks[0]?.reason).toHaveLength(160);
  });

  it('keeps five picks and counts the rest as dropped', () => {
    const { refs } = Picks.manyHunks(8);

    const { picks, dropped } = ReviewPickValidation.keep({
      answer: Picks.answer(
        ...Array.from({ length: 8 }, (_, index): [string, string] => [
          `h${index + 1}`,
          'Read it.',
        ]),
      ),
      refs,
    });

    expect(picks.map(({ hunkId }) => hunkId)).toHaveLength(5);
    expect(picks.at(-1)?.newStart).toBe(41);
    expect(dropped).toBe(3);
  });

  it('snapshots the first 40 lines and counts what it left out', () => {
    const lines = Array.from({ length: 55 }, (_, index) =>
      ReviewPickDiffs.line(
        `line ${index + 1}`,
        index % 2 === 0 ? 'added' : 'context',
      ),
    );
    const { refs } = ReviewPickInput.from({
      pull,
      diff: ReviewPickDiffs.diff([
        ReviewPickDiffs.file('src/cart.ts', [ReviewPickDiffs.hunk({ lines })]),
      ]),
      maxBytes: 120_000,
    });

    const { picks } = ReviewPickValidation.keep({
      answer: Picks.answer(['h1', 'Long hunk.']),
      refs,
    });

    expect(picks[0]?.lines).toHaveLength(40);
    expect(picks[0]?.lines[39]).toEqual({ kind: 'context', text: 'line 40' });
    expect(picks[0]?.moreLines).toBe(15);
  });
});

describe('ReviewPickValidation stored text', () => {
  it('strips NUL from a reason', () => {
    const { refs } = Picks.manyHunks(1);

    const { picks } = ReviewPickValidation.keep({
      answer: Picks.answer(['h1', 'Skips\u0000 the guard.']),
      refs,
    });

    expect(picks[0]?.reason).toBe('Skips the guard.');
  });

  it('strips NUL from snapshot lines', () => {
    const { refs } = ReviewPickInput.from({
      pull,
      diff: ReviewPickDiffs.diff([
        ReviewPickDiffs.file('src/cart.ts', [
          ReviewPickDiffs.hunk({
            lines: [ReviewPickDiffs.line('const a\u0000 = 1;')],
          }),
        ]),
      ]),
      maxBytes: 120_000,
    });

    const { picks } = ReviewPickValidation.keep({
      answer: Picks.answer(['h1', 'Reads it.']),
      refs,
    });

    expect(picks[0]?.lines).toEqual([{ kind: 'added', text: 'const a = 1;' }]);
  });

  it('drops a reason that is empty once trimmed and counts it', () => {
    const { refs } = Picks.manyHunks(3);

    const { picks, dropped } = ReviewPickValidation.keep({
      answer: Picks.answer(['h1', '  \n '], ['h2', '\u0000'], ['h3', 'Real.']),
      refs,
    });

    expect(picks.map(({ reason }) => reason)).toEqual(['Real.']);
    expect(dropped).toBe(2);
  });
});
