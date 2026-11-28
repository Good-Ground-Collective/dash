import { describe, expect, it } from 'vitest';

import { BriefingSegmentSpacing } from '#src/briefing/services/briefing-segment-spacing/briefing-segment-spacing.ts';

class Spaced {
  static read(...texts: string[]): string {
    return BriefingSegmentSpacing.apply(texts.map((text) => ({ text })))
      .map(({ text }) => text)
      .join('');
  }
}

describe('BriefingSegmentSpacing', () => {
  it('puts one space between segments that meet with none', () => {
    expect(Spaced.read('One.', 'Two.')).toBe('One. Two.');
  });

  it.each([
    ['whitespace ends the earlier segment', ['Merged ', '#241']],
    ['whitespace starts the later segment', ['Review', ' today']],
  ])('adds nothing when %s', (_name, texts) => {
    expect(Spaced.read(...texts)).toBe(texts.join(''));
  });

  it.each([['.'], [','], [';'], [':'], ['!'], ['?'], [')'], [']'], ['”']])(
    'adds no space before %s',
    (mark) => {
      expect(Spaced.read('Merged #241', mark)).toBe(`Merged #241${mark}`);
    },
  );

  it.each([['('], ['['], ['“']])('adds no space after %s', (mark) => {
    expect(Spaced.read(`See ${mark}`, 'the PR')).toBe(`See ${mark}the PR`);
  });

  it('writes the space beside plain text, never inside a link', () => {
    const spaced = BriefingSegmentSpacing.apply([
      { text: 'Review', url: null },
      { text: 'the auth PR', url: 'https://example.com/pr' },
      { text: 'today.', url: null },
    ]);

    expect(spaced.map(({ text }) => text)).toEqual([
      'Review ',
      'the auth PR',
      ' today.',
    ]);
  });

  it('ends the earlier link with the space when two links meet', () => {
    const spaced = BriefingSegmentSpacing.apply([
      { text: 'One', url: 'https://example.com/1' },
      { text: 'two', url: 'https://example.com/2' },
    ]);

    expect(spaced.map(({ text }) => text)).toEqual(['One ', 'two']);
  });
});
