import type { TrackerQuery } from '@dash/integrations-core';
import { describe, expect, it } from 'vitest';

import { TrackerGithub } from '#src/__tests__/support/tracker-github.ts';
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

  it('prices a full batch of ticket details, blocking issues included, at 6 points', () => {
    const ids = Array.from(
      { length: ticketDetailsBatchSize },
      (_, index) => `I_${String(index)}`,
    );

    expect(
      GithubQueryCost.of({
        document: githubTrackerQueries.ticketDetails,
        variables: { ids },
      }),
    ).toBe(6);
    expect(githubTrackerQueries.ticketDetails).toMatch(
      /blockedBy\(first:\s*20\)\s*\{\s*nodes\s*\{\s*id\s*\}\s*\}/,
    );
  });
});

describe('githubTrackerQueries mapped field cost', () => {
  it('prices a full batch of ticket details with the mapped fields at the same 6 points', () => {
    const ids = Array.from(
      { length: ticketDetailsBatchSize },
      (_, index) => `I_${String(index)}`,
    );

    expect(
      GithubQueryCost.of({
        document: githubTrackerQueries.mappedTicketDetails,
        variables: { ids },
      }),
    ).toBe(6);
    expect(githubTrackerQueries.mappedTicketDetails).toContain(
      'fieldValueByName(name: $priorityField)',
    );
    expect(githubTrackerQueries.mappedTicketDetails).toContain(
      'fieldValueByName(name: $dueField)',
    );
  });

  it('prices a page of a personal account’s mapped values at 1 point', () => {
    expect(
      GithubQueryCost.of({
        document: githubTrackerQueries.projectTicketFields,
        variables: { first: 100 },
      }),
    ).toBe(1);
  });
});

describe('githubTrackerQueries other cost', () => {
  it('prices one Project’s fields at 1 point', () => {
    expect(
      GithubQueryCost.of({
        document: githubTrackerQueries.projectFields,
        variables: {},
      }),
    ).toBe(1);
  });

  it('asks for the rate limit with every query', () => {
    for (const document of Object.values(githubTrackerQueries)) {
      expect(document).toContain('rateLimit { cost remaining resetAt }');
    }
  });
});

describe('githubTrackerQueries objective details', () => {
  it('asks for the body and first assignees of an epic, and the readme and short description of a Project, on both paths', async () => {
    const query: TrackerQuery = {
      installationId: '42',
      account: { login: 'acme', kind: 'organization' },
      projectIds: ['PVT_1', 'PVT_2'],
    };
    const personalQuery: TrackerQuery = {
      installationId: '42',
      account: { login: 'ada', kind: 'user' },
      projectsToken: 'ghp_fake_projects_token',
      projectIds: ['PVT_1'],
    };
    const organisation = TrackerGithub.organisation();
    const personal = TrackerGithub.personal();

    await organisation.tracker().read(query);
    await personal.tracker().read(personalQuery);

    const sent = (github: typeof organisation, operation: string): string => {
      expect(github.callsTo(operation)).not.toEqual([]);
      return github.documents.get(operation) ?? '';
    };
    for (const text of [
      sent(organisation, 'DashProjectEpics'),
      sent(personal, 'DashProjectIssues'),
    ]) {
      expect(text).toContain(
        'assignees(first: 5) { nodes { login name avatarUrl(size: 48) } }',
      );
      expect(text).toMatch(/\bbody\b/u);
    }
    for (const text of [
      sent(organisation, 'DashProjectsById'),
      sent(personal, 'DashProjectsById'),
    ]) {
      expect(text).toContain('shortDescription readme');
    }
  });
});
