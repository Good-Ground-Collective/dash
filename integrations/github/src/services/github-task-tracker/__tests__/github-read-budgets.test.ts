import {
  type TrackerQuery,
  TrackerRateLimitedError,
} from '@dash/integrations-core';
import { describe, expect, it } from 'vitest';

import {
  FakeGithubGraphql,
  GraphqlHttpReply,
} from '#src/__tests__/support/fake-github-graphql.ts';
import { TrackerGithub } from '#src/__tests__/support/tracker-github.ts';
import { TrackerNodes } from '#src/__tests__/support/tracker-nodes.ts';
import { GithubReadBudgets } from '#src/services/github-task-tracker/github-read-budgets.ts';

const query: TrackerQuery = {
  installationId: '42',
  account: { login: 'acme', kind: 'organization' },
};

describe('GithubReadBudgets', () => {
  it('reports the installation’s cost and the later reset of two nearly spent hours', () => {
    const budgets = new GithubReadBudgets();
    budgets.installation.record({
      cost: 3,
      remaining: 100,
      resetAt: '2026-11-29T13:00:00Z',
    });
    budgets.token.record({
      cost: 2,
      remaining: 50,
      resetAt: '2026-11-29T13:30:00Z',
    });

    expect(budgets.report()).toEqual({
      cost: { points: 3, remaining: 100, resetAt: '2026-11-29T13:00:00Z' },
      readAgainAfter: '2026-11-29T13:30:00Z',
    });
  });

  it('leaves out the token’s plentiful hour', () => {
    const budgets = new GithubReadBudgets();
    budgets.token.record({
      cost: 1,
      remaining: 4000,
      resetAt: '2026-11-29T13:30:00Z',
    });

    expect(budgets.report()).toEqual({});
  });
});

const resetEpochSeconds = String(Date.parse('2026-11-29T13:00:00Z') / 1000);
const resetAt = new Date('2026-11-29T13:00:00Z');

describe('GithubTaskTracker rate limit refusals', () => {
  it('stops with the reset time when GitHub answers with a rate limit error', async () => {
    const github = new FakeGithubGraphql().on({
      operation: 'DashProjects',
      reply: () =>
        new GraphqlHttpReply({
          status: 200,
          headers: { 'x-ratelimit-reset': resetEpochSeconds },
          body: {
            data: null,
            errors: [
              {
                type: 'RATE_LIMITED',
                message:
                  'API rate limit exceeded for installation ID 186595772',
              },
            ],
          },
        }),
    });

    await expect(github.tracker().read(query)).rejects.toThrow(
      new TrackerRateLimitedError({ provider: 'github', resetAt }),
    );
  });

  it('stops with the reset time when GitHub refuses with a 403 before any GraphQL', async () => {
    const github = new FakeGithubGraphql().on({
      operation: 'DashProjects',
      reply: () =>
        new GraphqlHttpReply({
          status: 403,
          headers: {
            'x-ratelimit-remaining': '0',
            'x-ratelimit-reset': resetEpochSeconds,
          },
          body: { message: 'API rate limit exceeded' },
        }),
    });

    await expect(github.tracker().read(query)).rejects.toMatchObject({
      name: 'TrackerRateLimitedError',
      resetAt,
    });
  });
});

describe('GithubTaskTracker rate limit budget', () => {
  it('reports the points the read spent and what GitHub left', async () => {
    const snapshot = await TrackerGithub.organisation().tracker().read(query);

    expect(snapshot.cost).toEqual({
      points: 4,
      remaining: 4900,
      resetAt: '2026-11-29T13:00:00Z',
    });
    expect(snapshot.readAgainAfter).toBeUndefined();
  });

  it('asks to be read again after the reset when a read leaves under 500 points', async () => {
    const github = new FakeGithubGraphql()
      .on({
        operation: 'DashProjects',
        reply: () =>
          TrackerNodes.projects({
            nodes: [TrackerNodes.project({ number: 1 })],
          }),
      })
      .on({
        operation: 'DashProjectEpics',
        reply: () =>
          TrackerNodes.epics({
            nodes: [TrackerNodes.epicItem({ number: 10 })],
            remaining: 450,
          }),
      });

    const snapshot = await github.tracker().read(query);

    expect(snapshot.epics).toHaveLength(1);
    expect(github.callsTo('DashTicketDetails')).toEqual([]);
    expect(snapshot.readAgainAfter).toBe('2026-11-29T13:00:00Z');
  });

  it('sends no further query once GitHub has left under 500 points', async () => {
    const github = new FakeGithubGraphql().on({
      operation: 'DashProjects',
      reply: () =>
        TrackerNodes.projects({
          nodes: [TrackerNodes.project({ number: 1 })],
          remaining: 120,
        }),
    });

    await expect(github.tracker().read(query)).rejects.toThrow(
      TrackerRateLimitedError,
    );
    expect(github.callsTo('DashProjectEpics')).toEqual([]);
  });
});

const personalQuery: TrackerQuery = {
  installationId: '42',
  account: { login: 'ada', kind: 'user' },
  projectsToken: 'ghp_fake_projects_token',
};

describe('GithubTaskTracker rate limits of a personal Projects token', () => {
  it('stops with the reset time when GitHub refuses the token’s query as rate limited', async () => {
    const github = TrackerGithub.personal().on({
      operation: 'DashUserProjects',
      reply: () =>
        new GraphqlHttpReply({
          status: 200,
          headers: { 'x-ratelimit-reset': resetEpochSeconds },
          body: {
            data: null,
            errors: [
              { type: 'RATE_LIMITED', message: 'API rate limit exceeded' },
            ],
          },
        }),
    });

    await expect(github.tracker().read(personalQuery)).rejects.toThrow(
      new TrackerRateLimitedError({ provider: 'github', resetAt }),
    );
    expect(github.callsTo('DashProjectIssues')).toEqual([]);
  });

  it('sends no query once the token’s answer leaves under 500 points, though the installation has plenty', async () => {
    const github = TrackerGithub.personal().on({
      operation: 'DashUserProjectItems',
      reply: () =>
        TrackerNodes.userItems({
          nodes: [TrackerNodes.itemReference({ number: 10 })],
          endCursor: 'next',
          remaining: 120,
        }),
    });

    await expect(github.tracker().read(personalQuery)).rejects.toThrow(
      TrackerRateLimitedError,
    );
    expect(github.callsTo('DashUserProjectItems')).toHaveLength(1);
  });

  it('asks to be read again after the later reset when the installation’s hour is left nearly spent', async () => {
    const github = TrackerGithub.personal().on({
      operation: 'DashProjectIssues',
      reply: () =>
        TrackerNodes.projectIssues({
          nodes: [TrackerNodes.epicIssue({ number: 10 })],
          remaining: 450,
        }),
    });

    const snapshot = await github.tracker().read(personalQuery);

    expect(snapshot.readAgainAfter).toBe('2026-11-29T13:00:00Z');
  });
});
