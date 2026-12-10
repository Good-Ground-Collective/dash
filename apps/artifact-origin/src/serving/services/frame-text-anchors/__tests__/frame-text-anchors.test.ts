import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

import { describe, expect, it } from 'vitest';

interface Anchor {
  quote: string;
  prefix: string;
  suffix: string;
}

interface TextMatching {
  maxContext: number;
  placeOf: (props: { text: string; anchor: Anchor }) => number | null;
  occurrencesOf: (props: { text: string; quote: string }) => number[];
  contextScore: (props: { text: string; at: number; anchor: Anchor }) => number;
}

class Matching {
  static load(): TextMatching {
    const source = readFileSync(
      new URL(
        '../../../resources/text-anchors/text-matching.js',
        import.meta.url,
      ),
      'utf8',
    );
    // SAFETY: the script's last expression is the object `dashArtifactTextMatching` returns, which has the members `TextMatching` names.
    return runInNewContext(
      `${source}\ndashArtifactTextMatching();`,
    ) as TextMatching;
  }

  /** `count` copies of `quote` apart by spaces, the 501st wrapped in an `x` and a `y`. */
  static repeated(props: { quote: string; count: number }): string {
    return Array.from({ length: props.count }, (_, index) =>
      index === 500 ? `x${props.quote}y` : props.quote,
    ).join(' ');
  }

  static anchor(props: {
    quote: string;
    prefix?: string;
    suffix?: string;
  }): Anchor {
    return { prefix: '', suffix: '', ...props };
  }
}

const matching = Matching.load();
const { anchor } = Matching;

describe('placeOf', () => {
  it('places a quote that occurs once', () => {
    const text = 'The grouped layout moves next week.';

    expect(
      matching.placeOf({ text, anchor: anchor({ quote: 'grouped layout' }) }),
    ).toBe(4);
  });

  it('finds nothing for a quote that is gone', () => {
    expect(
      matching.placeOf({
        text: 'Nothing here.',
        anchor: anchor({ quote: 'grouped layout' }),
      }),
    ).toBeNull();
  });

  it('wants matching context for a short quote that occurs once', () => {
    const text = 'Ship it on Monday.';
    const quote = 'Monday';

    expect(
      matching.placeOf({
        text,
        anchor: anchor({ quote, prefix: 'Ship it on ', suffix: '.' }),
      }),
    ).toBe(11);
    expect(
      matching.placeOf({
        text,
        anchor: anchor({ quote, prefix: 'Move it to ', suffix: '!' }),
      }),
    ).toBeNull();
  });

  it('picks the occurrence its context singles out, and refuses a tie', () => {
    const text = 'Plan A: the draft ships. Plan B: the draft waits.';
    const quote = 'the draft';

    expect(
      matching.placeOf({
        text,
        anchor: anchor({ quote, prefix: 'Plan B: ', suffix: ' waits.' }),
      }),
    ).toBe(text.lastIndexOf(quote));
    expect(
      matching.placeOf({
        text,
        anchor: anchor({ quote, prefix: 'Plan C: ', suffix: ' ends.' }),
      }),
    ).toBeNull();
  });
});

describe('placeOf cap', () => {
  it('refuses a quote that occurs more often than the cap, and takes one at it', () => {
    const quote = 'repeated quote';
    const target = anchor({ quote, prefix: 'x', suffix: 'y' });
    const atCap = Matching.repeated({ quote, count: 1000 });

    expect(matching.placeOf({ text: atCap, anchor: target })).toBe(
      atCap.indexOf(`x${quote}y`) + 1,
    );
    expect(
      matching.placeOf({
        text: Matching.repeated({ quote, count: 1001 }),
        anchor: target,
      }),
    ).toBeNull();
  });
});

describe('occurrencesOf', () => {
  it('collects one past the cap, so the caller can tell there are too many', () => {
    const text = 'ab'.repeat(5000);

    expect(matching.occurrencesOf({ text, quote: 'ab' })).toHaveLength(1001);
  });

  it('finds overlapping occurrences', () => {
    expect(matching.occurrencesOf({ text: 'aaaa', quote: 'aa' })).toEqual([
      0, 1, 2,
    ]);
  });
});

describe('contextScore', () => {
  it('counts the characters shared before and after the quote', () => {
    const text = 'see the grouped layout now';
    const score = matching.contextScore({
      text,
      at: 8,
      anchor: anchor({
        quote: 'grouped layout',
        prefix: 'say the ',
        suffix: ' nowhere',
      }),
    });

    expect(score).toBe(5 + 4);
  });

  it('looks no further than the context window', () => {
    const before = 'z'.repeat(matching.maxContext + 50);
    const text = `${before}quote`;
    const score = matching.contextScore({
      text,
      at: before.length,
      anchor: anchor({ quote: 'quote', prefix: before }),
    });

    expect(score).toBe(matching.maxContext);
  });
});
