import { describe, expect, it } from 'vitest';

import { TicketRef } from '#src/tickets/definitions/ticket-refs/ticket-ref.ts';

describe('TicketRef.of', () => {
  it.each([
    ['https://github.com/Acme/App/issues/12', 'acme/app#12'],
    ['http://www.github.com/acme/app/issues/12/', 'acme/app#12'],
    ['https://github.com/acme/app/issues/12#issuecomment-5', 'acme/app#12'],
    ['Acme/App#12', 'acme/app#12'],
    [
      'https://Acme.atlassian.net/browse/web-7',
      'acme.atlassian.net/browse/WEB-7',
    ],
    [
      'https://acme.atlassian.net/browse/WEB-7?focusedId=3',
      'acme.atlassian.net/browse/WEB-7',
    ],
  ])('reads %s as %s', (text, expected) => {
    expect(TicketRef.of(text)).toBe(expected);
  });

  it.each([
    '#12',
    'https://github.com/acme/app/pull/12',
    'https://github.com/acme/app',
    'WEB-7',
    '',
  ])('finds no ticket in %j', (text) => {
    expect(TicketRef.of(text)).toBeNull();
  });

  it('finds none in nothing', () => {
    expect(TicketRef.of(null)).toBeNull();
    expect(TicketRef.of(undefined)).toBeNull();
  });
});

describe('TicketRef.label', () => {
  it('names a GitHub issue by repository and number', () => {
    expect(TicketRef.label('https://github.com/acme/app/issues/12')).toBe(
      'acme/app#12',
    );
  });

  it('names a Jira issue by its key', () => {
    expect(TicketRef.label('https://acme.atlassian.net/browse/web-7')).toBe(
      'WEB-7',
    );
  });
});

describe('TicketRef.matching', () => {
  it('keeps the items of the given tickets, with the form each matched by', () => {
    const items = [
      { id: 1, ticket: 'https://github.com/acme/app/issues/12' },
      { id: 2, ticket: 'https://github.com/acme/app/issues/13' },
      { id: 3, ticket: null },
    ];

    expect(TicketRef.matching(items, new Set(['acme/app#12']))).toEqual([
      { id: 1, ticket: items[0]?.ticket, ref: 'acme/app#12' },
    ]);
  });
});

class LikePatterns {
  static covers(text: string, refs: string[]): boolean {
    return TicketRef.likePatterns(refs).some((pattern) =>
      LikePatterns.asRegExp(pattern).test(text),
    );
  }

  private static literally(character: string): string {
    return character.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
  }

  private static asRegExp(pattern: string): RegExp {
    const source = [...pattern].reduce<{ out: string; escaped: boolean }>(
      (state, character) => {
        if (!state.escaped && character === '\\') {
          return { ...state, escaped: true };
        }
        const out = state.escaped
          ? LikePatterns.literally(character)
          : ({ '%': '[\\s\\S]*', _: '[\\s\\S]' }[character] ??
            LikePatterns.literally(character));
        return { out: state.out + out, escaped: false };
      },
      { out: '', escaped: false },
    ).out;
    return new RegExp(`^${source}$`, 'iu');
  }
}

describe('TicketRef.likePatterns for GitHub issues', () => {
  it.each([
    'acme/app#12',
    'Acme/App#12',
    'https://github.com/acme/app/issues/12',
    'http://www.github.com/ACME/app/issues/12/',
    'https://github.com/acme/app/issues/12#issuecomment-5',
    'https://github.com/acme/app/issues/12?x=1',
  ])('matches %s for acme/app#12', (text) => {
    expect(LikePatterns.covers(text, ['acme/app#12'])).toBe(true);
  });

  it.each([
    'acme/app#123',
    'acme/app#1',
    'https://github.com/acme/app/issues/123',
    'acme/other#12',
  ])('does not match %s for acme/app#12', (text) => {
    expect(LikePatterns.covers(text, ['acme/app#12'])).toBe(false);
  });

  it('escapes underscores so they match only themselves', () => {
    expect(TicketRef.likePatterns(['acme/my_app#1'])).toContain(
      '%acme/my\\_app#1',
    );
    expect(LikePatterns.covers('acme/my_app#1', ['acme/my_app#1'])).toBe(true);
    expect(LikePatterns.covers('acme/myXapp#1', ['acme/my_app#1'])).toBe(false);
  });
});

describe('TicketRef.likePatterns for Jira issues', () => {
  const refs = ['acme.atlassian.net/browse/WEB-7'];

  it('matches the browse URL however it is written', () => {
    expect(
      LikePatterns.covers('https://acme.atlassian.net/browse/web-7', refs),
    ).toBe(true);
    expect(
      LikePatterns.covers(
        'https://acme.atlassian.net/browse/WEB-7?focusedId=3',
        refs,
      ),
    ).toBe(true);
    expect(
      LikePatterns.covers('https://acme.atlassian.net:443/browse/WEB-7', refs),
    ).toBe(true);
  });

  it('does not match a key with more digits', () => {
    const longer = 70;

    expect(
      LikePatterns.covers(
        `https://acme.atlassian.net/browse/WEB-${longer}`,
        refs,
      ),
    ).toBe(false);
  });

  it('gives no pattern for no tickets', () => {
    expect(TicketRef.likePatterns([])).toEqual([]);
  });
});
