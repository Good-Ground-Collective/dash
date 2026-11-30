import { describe, expect, it } from 'vitest';

import { GithubQueryCost } from '#src/__tests__/support/github-query-cost.ts';
import { githubActivityQueries } from '#src/contracts/github-activity-queries.ts';

const batchSize = 10;

const fullSearchPage = { pageSize: 50 };

describe('githubActivityQueries check contexts', () => {
  it('names the checks of authored pull requests only, so review requests and merges keep a flat cost', () => {
    const { search } = githubActivityQueries;
    const authoredStart = search.indexOf('authored: search');
    const assignedStart = search.indexOf('assigned: search');

    expect(search.match(/contexts\(first: 100\)/gu)).toHaveLength(1);
    expect(search.slice(authoredStart, assignedStart)).toContain(
      'contexts(first: 100)',
    );
    expect(search.match(/contexts\(first: 1\)/gu)).toHaveLength(2);
  });

  it('asks for the issues a pull request closes on merged pull requests only', () => {
    const { search } = githubActivityQueries;
    const mergedStart = search.indexOf('merged: search');

    expect(search.match(/closingIssuesReferences/gu)).toHaveLength(1);
    expect(search.slice(mergedStart)).toContain(
      'closingIssuesReferences(first: 10) { nodes { number repository { nameWithOwner } } }',
    );
  });

  it('asks for each author’s photo at the size the feed draws, on the fields it already reads', () => {
    const { search } = githubActivityQueries;

    expect(
      search.match(/author \{ login avatarUrl\(size: 40\) \}/gu),
    ).toHaveLength(4);
    expect(githubActivityQueries.releases(1)).toContain(
      'author { login avatarUrl(size: 40) }',
    );
  });

  it('reads the rollup state and every check of each default branch head', () => {
    const query = githubActivityQueries.defaultBranches(1);

    expect(query).toContain('statusCheckRollup');
    expect(query).toContain('contexts(first: 100)');
    expect(query).toContain('... on StatusContext');
    expect(query).toContain(
      'checkSuite { app { slug } workflowRun { databaseId } }',
    );
  });
});

describe('githubActivityQueries cost', () => {
  it('keeps a search page of 50 per search, with all four searches, at or under the 7 points GitHub measured', () => {
    expect(
      GithubQueryCost.of({
        document: githubActivityQueries.search,
        variables: fullSearchPage,
      }),
    ).toBeLessThanOrEqual(7);
  });

  it('keeps a batch of ten default branches at the 1 point GitHub measured', () => {
    expect(
      GithubQueryCost.of({
        document: githubActivityQueries.defaultBranches(batchSize),
        variables: {},
      }),
    ).toBe(1);
  });

  it('keeps a batch of ten repositories’ releases at the 1 point GitHub measured', () => {
    expect(
      GithubQueryCost.of({
        document: githubActivityQueries.releases(batchSize),
        variables: {},
      }),
    ).toBe(1);
  });

  it('asks for the rate limit with every query', () => {
    for (const document of [
      githubActivityQueries.search,
      githubActivityQueries.defaultBranches(1),
      githubActivityQueries.releases(1),
    ]) {
      expect(document).toContain('rateLimit { cost remaining resetAt }');
    }
  });
});
