import { describe, expect, it } from 'vitest';
import { ObjectivesFilterQuery } from '#lib/objectives/remembered-filter/objectives-filter-query.ts';

class Visit {
  static query(search: string): ObjectivesFilterQuery {
    return new ObjectivesFilterQuery({
      searchParams: new URLSearchParams(search),
    });
  }
}

describe('ObjectivesFilterQuery', () => {
  it('reads each facet as a list and drops values the page does not know', () => {
    const query = Visit.query(
      '?show=done,archived&priority=P1,none,P9&due=week&source=jira,github',
    );

    expect(query.filter).toEqual({
      show: ['done'],
      priority: ['P1', 'none'],
      due: ['week'],
      source: ['github', 'jira'],
    });
  });

  it('counts any filter param as a choice, even an empty one', () => {
    expect(Visit.query('').chosen).toBe(false);
    expect(Visit.query('?other=1').chosen).toBe(false);
    expect(Visit.query('?show=').chosen).toBe(true);
    expect(Visit.query('?due=week').chosen).toBe(true);
  });

  it('spells a filter as the query that shows it, empty when it narrows nothing', () => {
    expect(
      ObjectivesFilterQuery.searchFor({
        show: ['parked', 'done'],
        priority: ['P1'],
        due: [],
        source: ['github'],
      }),
    ).toBe('show=parked%2Cdone&priority=P1&source=github');
    expect(
      ObjectivesFilterQuery.searchFor({
        show: [],
        priority: [],
        due: [],
        source: [],
      }),
    ).toBe('');
  });
});
