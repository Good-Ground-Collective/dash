import { describe, expect, it } from 'vitest';

import { TicketRef } from '#src/objectives/definitions/ticket-refs/ticket-ref.ts';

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
