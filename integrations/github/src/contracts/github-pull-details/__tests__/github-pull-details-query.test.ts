import { describe, expect, it } from 'vitest';

import { githubPullDetailsQuery } from '#src/contracts/github-pull-details/github-pull-details-query.ts';

/** Reads a query's selections without a GraphQL parser. */
class QuerySelections {
  /** The field names selected directly under `field`, with every nested selection left out. */
  static ownFields(query: string, field: string): string[] {
    const opening = query.indexOf('{', query.indexOf(field));
    let depth = 0;
    let direct = '';
    for (const character of query.slice(opening)) {
      if (character === '{') depth += 1;
      if (depth === 1) direct += character;
      if (character === '}') depth -= 1;
      if (depth === 0) break;
    }
    return direct
      .replace(/\([^)]*\)/gu, '')
      .split(/[\s{}]+/u)
      .filter((name) => name !== '');
  }
}

describe('githubPullDetailsQuery', () => {
  it.each(['comments', 'reviews'])(
    'asks for the rendered body of %s',
    (connection) => {
      const selection = new RegExp(
        `${connection}\\(last: \\d+\\) \\{[^}]*bodyHTML`,
        'u',
      );

      expect(githubPullDetailsQuery).toMatch(selection);
    },
  );

  it('asks for the rendered body of the pull request itself, not only of its comments and reviews', () => {
    const own = QuerySelections.ownFields(
      githubPullDetailsQuery,
      'pullRequest(number: $number)',
    );

    expect(own).toEqual(expect.arrayContaining(['body', 'bodyHTML']));
  });
});
