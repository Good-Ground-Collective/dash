import { describe, expect, it } from 'vitest';
import { ObjectiveFacets } from '#lib/objectives/facets/objective-facets.ts';
import { ObjectiveFilter } from '#lib/objectives/objective-filter.ts';
import { ObjectiveFilterTokens } from '#lib/objectives/facets/objective-filter-tokens.ts';

class Tokens {
  static at(href: string, providers = ['github']): ObjectiveFilterTokens {
    const url = new URL(href, 'http://localhost');
    return new ObjectiveFilterTokens({
      url,
      filter: new ObjectiveFilter({ url }),
      facets: new ObjectiveFacets({
        url,
        providers,
        timeZone: 'UTC',
        now: new Date('2026-12-02T12:00:00Z'),
      }),
    });
  }
}

describe('ObjectiveFilterTokens', () => {
  it('has no tokens and a zero count with nothing set', () => {
    const tokens = Tokens.at('/objectives');

    expect(tokens.tokens).toEqual([]);
    expect(tokens.count).toBe(0);
  });

  it('lists Show, Priority and Due groups, and Source only with several providers', () => {
    expect(Tokens.at('/objectives').sections.map(({ label }) => label)).toEqual(
      ['Show', 'Priority', 'Due'],
    );
    expect(
      Tokens.at('/objectives', ['github', 'jira']).sections.map(
        ({ label }) => label,
      ),
    ).toEqual(['Show', 'Source', 'Priority', 'Due']);
  });

  it('makes one removable token per active choice, in group order', () => {
    const tokens = Tokens.at(
      '/objectives?show=done&priority=P1,none&due=overdue',
    );

    expect(tokens.count).toBe(4);
    expect(
      tokens.tokens.map(({ key, text, removeLabel }) => [
        key,
        text,
        removeLabel,
      ]),
    ).toEqual([
      ['show:done', 'Show: Done', 'Remove Show Done'],
      ['priority:P1', 'Priority: P1', 'Remove Priority P1'],
      ['priority:none', 'Priority: No priority', 'Remove Priority No priority'],
      ['due:overdue', 'Due: Overdue', 'Remove Due Overdue'],
    ]);
  });

  it('removes only its own choice, keeping the others', () => {
    const tokens = Tokens.at('/objectives?show=done&priority=P1,none');
    const p1 = tokens.tokens.find(({ key }) => key === 'priority:P1');

    expect(p1?.href).toBe('/objectives?show=done&priority=none');
    expect(tokens.tokens.find(({ key }) => key === 'show:done')?.href).toBe(
      '/objectives?priority=P1%2Cnone',
    );
  });

  it('names the source token by its tracker', () => {
    const tokens = Tokens.at('/objectives?source=jira', ['github', 'jira']);

    expect(tokens.tokens.map(({ text }) => text)).toEqual(['Source: Jira']);
  });

  it('clears every filter and keeps the rest of the query', () => {
    expect(
      Tokens.at('/objectives?show=done&priority=P1&due=week&q=x').clearHref,
    ).toBe('/objectives?q=x');
    expect(Tokens.at('/objectives?priority=P1').clearHref).toBe('/objectives');
  });

  it('ignores unknown values, so they make no token', () => {
    expect(Tokens.at('/objectives?priority=P9&show=nope').count).toBe(0);
  });
});

describe('ObjectiveFilterTokens on a page that remembers its filter', () => {
  it('keeps an empty param in the last token’s remove link and in Clear, so clearing stays cleared', () => {
    const url = new URL('/objectives?priority=P1&q=x', 'http://localhost');
    const tokens = new ObjectiveFilterTokens({
      url,
      filter: new ObjectiveFilter({ url, remembers: true }),
      facets: new ObjectiveFacets({
        url,
        remembers: true,
        providers: ['github'],
        timeZone: 'UTC',
        now: new Date('2026-12-02T12:00:00Z'),
      }),
      remembers: true,
    });

    expect(tokens.tokens.map(({ href }) => href)).toEqual([
      '/objectives?priority=&q=x',
    ]);
    expect(tokens.clearHref).toBe('/objectives?q=x&show=');
  });
});
