import { describe, expect, it } from 'vitest';

import { githubPullDetailsQuery } from '#src/contracts/github-pull-details/github-pull-details-query.ts';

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

  it('asks for the rendered body of the pull request itself', () => {
    expect(githubPullDetailsQuery).toMatch(
      /pullRequest\(number: \$number\) \{\s*body bodyHTML/u,
    );
  });
});
