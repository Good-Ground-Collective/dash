import { type ActivityQuery } from '@dash/integrations-core';
import { describe, expect, it } from 'vitest';

import { ActivityNodes } from '#src/__tests__/support/activity-nodes.ts';
import { FakeGithubGraphql } from '#src/__tests__/support/fake-github-graphql.ts';
import { GraphqlHttpReply } from '#src/__tests__/support/graphql-http-reply.ts';

const query: ActivityQuery = {
  installationId: '42',
  account: { login: 'acme', kind: 'organization' },
  viewerLogin: 'octocat',
  activeSince: '2026-10-27T12:00:00Z',
  since: '2026-11-25T12:00:00Z',
  watchedRepositories: [],
  failingRepositories: [],
};

const acmeApp = { fullName: 'acme/app', pushedAt: '2026-11-26T09:00:00Z' };
const resetAt = '2026-11-29T13:00:00Z';
const resetEpochSeconds = String(Date.parse(resetAt) / 1000);

class Budget {
  static left(props: { cost: number; remaining: number }) {
    return { ...props, resetAt };
  }

  /** Every operation of the feed answers empty, with its own cost and what is left after it. */
  static github(props: {
    search: { cost: number; remaining: number };
    branches: { cost: number; remaining: number };
    releases: { cost: number; remaining: number };
  }): FakeGithubGraphql {
    const empty = new FakeGithubGraphql()
      .withEmptyActivity()
      .withInstalledRepositories([acmeApp]);
    const answer = (
      operation: string,
      budget: { cost: number; remaining: number },
    ) =>
      empty.on({
        operation,
        reply: (call) => {
          const base =
            operation === 'DashActivity'
              ? {
                  review: ActivityNodes.page({ nodes: [] }),
                  authored: ActivityNodes.page({ nodes: [] }),
                  assigned: ActivityNodes.page({ nodes: [] }),
                  merged: ActivityNodes.page({ nodes: [] }),
                }
              : Object.fromEntries(
                  Object.keys(call.variables)
                    .filter((key) => key.startsWith('owner'))
                    .map((key) => [
                      `repository${key.slice('owner'.length)}`,
                      operation === 'DashReleases'
                        ? ActivityNodes.releasesNode({ fullName: 'acme/app' })
                        : ActivityNodes.defaultBranchNode({
                            fullName: 'acme/app',
                          }),
                    ]),
                );
          return { data: { ...base, rateLimit: Budget.left(budget) } };
        },
      });
    answer('DashActivity', props.search);
    answer('DashDefaultBranches', props.branches);
    answer('DashReleases', props.releases);
    return empty;
  }
}

describe('GithubActivityFeed rate limit budget', () => {
  it('selects the rate limit in every query it sends', async () => {
    const github = Budget.github({
      search: { cost: 7, remaining: 4993 },
      branches: { cost: 1, remaining: 4992 },
      releases: { cost: 1, remaining: 4991 },
    });

    await github.feed().read(query);

    expect(
      [...github.documents.values()].every((document) =>
        document.includes('rateLimit { cost remaining resetAt }'),
      ),
    ).toBe(true);
    expect([...github.documents.keys()].toSorted()).toEqual([
      'DashActivity',
      'DashDefaultBranches',
      'DashReleases',
    ]);
  });

  it('reports the points the read spent and what GitHub left after its latest query', async () => {
    const github = Budget.github({
      search: { cost: 7, remaining: 4993 },
      branches: { cost: 1, remaining: 4992 },
      releases: { cost: 1, remaining: 4991 },
    });

    const activity = await github.feed().read(query);

    expect(activity.cost).toEqual({ points: 9, remaining: 4991, resetAt });
    expect(activity.readAgainAfter).toBeUndefined();
  });

  it('asks to be read again after the reset when a read leaves under 500 points', async () => {
    const github = Budget.github({
      search: { cost: 7, remaining: 600 },
      branches: { cost: 1, remaining: 520 },
      releases: { cost: 1, remaining: 499 },
    });

    const activity = await github.feed().read(query);

    expect(activity.cost?.remaining).toBe(499);
    expect(activity.readAgainAfter).toBe(resetAt);
  });

  it('sends no further query once GitHub has left under 500 points', async () => {
    const github = Budget.github({
      search: { cost: 7, remaining: 450 },
      branches: { cost: 1, remaining: 449 },
      releases: { cost: 1, remaining: 448 },
    });

    await expect(github.feed().read(query)).rejects.toMatchObject({
      name: 'TrackerRateLimitedError',
      resetAt: new Date(resetAt),
    });
    expect(github.callsTo('DashActivity')).toHaveLength(1);
    expect(github.callsTo('DashDefaultBranches')).toEqual([]);
    expect(github.callsTo('DashReleases')).toEqual([]);
  });
});

describe('GithubActivityFeed rate limit refusals', () => {
  it('stops with the reset time when GitHub answers with a rate limit error', async () => {
    const github = new FakeGithubGraphql().on({
      operation: 'DashActivity',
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

    await expect(github.feed().read(query)).rejects.toMatchObject({
      name: 'TrackerRateLimitedError',
      resetAt: new Date(resetAt),
    });
  });

  it('stops with the reset time when GitHub refuses with a 403 before any GraphQL', async () => {
    const github = new FakeGithubGraphql().on({
      operation: 'DashActivity',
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

    await expect(github.feed().read(query)).rejects.toMatchObject({
      name: 'TrackerRateLimitedError',
      resetAt: new Date(resetAt),
    });
  });
});

describe('GithubActivityFeed rate limit refusal after a batch', () => {
  it('stops when a later batch is refused', async () => {
    const github = Budget.github({
      search: { cost: 7, remaining: 4993 },
      branches: { cost: 1, remaining: 4992 },
      releases: { cost: 1, remaining: 4991 },
    }).on({
      operation: 'DashReleases',
      reply: () =>
        new GraphqlHttpReply({
          status: 429,
          headers: { 'retry-after': '60' },
          body: { message: 'Too many requests' },
        }),
    });

    await expect(github.feed().read(query)).rejects.toMatchObject({
      name: 'TrackerRateLimitedError',
    });
  });
});
