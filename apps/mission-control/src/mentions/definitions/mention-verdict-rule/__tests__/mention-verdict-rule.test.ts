import { describe, expect, it } from 'vitest';

import { MentionVerdictRule } from '#src/mentions/definitions/mention-verdict-rule/mention-verdict-rule.ts';

class Verdicts {
  static classified(actionableProbability: number) {
    return {
      override: null,
      outcome: 'classified' as const,
      actionableProbability,
    };
  }
}

describe('MentionVerdictRule', () => {
  it.each([
    [0.7, true],
    [0.99, true],
    [0.6999, false],
    [0, false],
  ])('shows a judged mention at probability %s: %s', (probability, shown) => {
    expect(MentionVerdictRule.shown(Verdicts.classified(probability))).toBe(
      shown,
    );
  });

  it('shows a mention that was not judged, so nothing is silently lost', () => {
    expect(
      MentionVerdictRule.shown({
        override: null,
        outcome: 'unclassified',
        actionableProbability: null,
      }),
    ).toBe(true);
  });

  it('lets the person’s choice outrank the verdict either way', () => {
    expect(
      MentionVerdictRule.shown({
        ...Verdicts.classified(0.1),
        override: 'show',
      }),
    ).toBe(true);
    expect(
      MentionVerdictRule.shown({
        ...Verdicts.classified(0.99),
        override: 'hide',
      }),
    ).toBe(false);
  });

  it('orders by the urgency judged and puts an unjudged mention in the middle', () => {
    expect(MentionVerdictRule.urgency({ urgency: 5 })).toBe(5);
    expect(MentionVerdictRule.urgency({ urgency: null })).toBe(3);
  });
});
