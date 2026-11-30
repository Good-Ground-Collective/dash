import { describe, expect, it } from 'vitest';

import { GithubQueryCost } from '#src/__tests__/support/github-query-cost.ts';
import {
  githubTrackerQueries,
  ticketDetailsBatchSize,
} from '#src/contracts/github-tracker-queries.ts';

const nestedUnderEverySubIssue = `
query DashProjectEpics($projectId: ID!, $first: Int!, $after: String, $filter: String!, $tickets: Int!) {
  node(id: $projectId) {
    ... on ProjectV2 {
      items(first: $first, after: $after, query: $filter) {
        nodes {
          content {
            ... on Issue {
              labels(first: 20) { nodes { name } }
              subIssues(first: $tickets) { totalCount nodes {
                id labels(first: 20) { nodes { name } }
                assignees(first: 10) { nodes { login } }
                comments(last: 1) { nodes { url } }
                closedByPullRequestsReferences(first: 5, includeClosedPrs: true) { nodes { url } }
              } }
            }
          }
        }
      }
    }
  }
}`;

const fullEpicsPage = { first: 50, tickets: 50 };

describe('githubTrackerQueries cost', () => {
  it('prices the old epics query at the 101 points GitHub measured', () => {
    expect(
      GithubQueryCost.of({
        document: nestedUnderEverySubIssue,
        variables: fullEpicsPage,
      }),
    ).toBe(101);
  });

  it('keeps an epics page of 50 epics with 50 sub-issues each at or under 25 points', () => {
    expect(
      GithubQueryCost.of({
        document: githubTrackerQueries.epics,
        variables: fullEpicsPage,
      }),
    ).toBeLessThanOrEqual(25);
  });

  it('prices a full batch of ticket details at 4 points', () => {
    const ids = Array.from(
      { length: ticketDetailsBatchSize },
      (_, index) => `I_${String(index)}`,
    );

    expect(
      GithubQueryCost.of({
        document: githubTrackerQueries.ticketDetails,
        variables: { ids },
      }),
    ).toBe(4);
  });

  it('asks for the rate limit with every query', () => {
    for (const document of Object.values(githubTrackerQueries)) {
      expect(document).toContain('rateLimit { cost remaining resetAt }');
    }
  });
});
