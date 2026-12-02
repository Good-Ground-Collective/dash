import { describe, expect, it } from 'vitest';

import { MentionExcerpt } from '#src/mentions/services/mention-excerpt/mention-excerpt.ts';

describe('MentionExcerpt', () => {
  it('drops the lines the author quoted and keeps what they wrote', () => {
    expect(
      MentionExcerpt.of(
        '> earlier words\n\n@ada can you look at this?\nThanks',
      ),
    ).toBe('@ada can you look at this? Thanks');
  });

  it('falls back to the quoted text when nothing else was written', () => {
    expect(MentionExcerpt.of('> only a quote')).toBe('> only a quote');
  });

  it('cuts a long text to 240 characters with an ellipsis', () => {
    const excerpt = MentionExcerpt.of(`@ada ${'word '.repeat(100)}`);

    expect(Array.from(excerpt)).toHaveLength(240);
    expect(excerpt.endsWith('…')).toBe(true);
  });

  it('says so when there is no text at all', () => {
    expect(MentionExcerpt.of('  \n ')).toBe('(no text)');
  });
});
