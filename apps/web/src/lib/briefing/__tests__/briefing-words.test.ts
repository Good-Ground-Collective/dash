import { describe, expect, it } from 'vitest';
import { BriefingWords } from '#lib/briefing/briefing-words.ts';

const link = 'https://example.com/pr/1';

class Shown {
  static text(...segments: { text: string; href?: string }[]): string {
    return BriefingWords.of(
      segments.map(({ text, href }) => ({ text, href: href ?? null })),
    )
      .map(({ text, spaceBefore }) => (spaceBefore ? ` ${text}` : text))
      .join('');
  }
}

describe('BriefingWords', () => {
  it('shows one space between sentences stored without one', () => {
    expect(
      Shown.text(
        { text: 'Two reviews wait for you.', href: link },
        { text: 'The failed CI run is recorded here.', href: link },
      ),
    ).toBe('Two reviews wait for you. The failed CI run is recorded here.');
  });

  it('spaces a mid-sentence link and leaves existing spaces alone', () => {
    expect(
      Shown.text(
        { text: 'Review' },
        { text: 'the auth PR', href: link },
        { text: ' today.' },
      ),
    ).toBe('Review the auth PR today.');
    expect(Shown.text({ text: 'Merged ' }, { text: '#241', href: link })).toBe(
      'Merged #241',
    );
  });

  it.each([['.'], [','], [';'], [':'], ['!'], ['?'], [')'], ['”']])(
    'adds no space before %s',
    (mark) => {
      expect(Shown.text({ text: 'Merged', href: link }, { text: mark })).toBe(
        `Merged${mark}`,
      );
    },
  );

  it('adds no space after an opening bracket', () => {
    expect(Shown.text({ text: 'See (' }, { text: 'the PR', href: link })).toBe(
      'See (the PR',
    );
  });

  it('keeps the space outside the link', () => {
    const [, second] = BriefingWords.of([
      { text: 'First', href: link },
      { text: 'second', href: link },
    ]);

    expect(second).toEqual({ text: 'second', href: link, spaceBefore: true });
  });

  it('keeps URL and markdown text literal when the segment has no href', () => {
    const text =
      'See https://evil.example/login or [the card](https://evil.example/x).';

    expect(BriefingWords.of([{ text, href: null }])).toEqual([
      { text, href: null, spaceBefore: false },
    ]);
  });
});
