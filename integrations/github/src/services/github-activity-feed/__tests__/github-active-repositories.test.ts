import type { ActivityQuery } from '@dash/integrations-core';
import { describe, expect, it } from 'vitest';

import { ActivityNodes } from '#src/__tests__/support/activity-nodes.ts';
import {
  FakeGithubGraphql,
  type InstalledRepository,
} from '#src/__tests__/support/fake-github-graphql.ts';

const query: ActivityQuery = {
  installationId: '42',
  account: { login: 'acme', kind: 'organization' },
  viewerLogin: 'octocat',
  activeSince: '2026-10-27T12:00:00Z',
  since: '2026-11-25T12:00:00Z',
  watchedRepositories: [],
  failingRepositories: [],
};

const { page, pullRequestNode } = ActivityNodes;

class InstalledRepositories {
  static pushed(props: {
    count: number;
    prefix: string;
    newestFirst?: boolean;
  }): InstalledRepository[] {
    return Array.from({ length: props.count }, (_, index) => ({
      fullName: `acme/${props.prefix}-${index}`,
      pushedAt: new Date(
        Date.parse('2026-11-26T12:00:00Z') -
          (props.newestFirst === false ? props.count - index : index) * 60_000,
      ).toISOString(),
    }));
  }

  static dormant(count: number): InstalledRepository[] {
    return Array.from({ length: count }, (_, index) => ({
      fullName: `acme/dormant-${index}`,
      pushedAt: '2026-09-01T00:00:00Z',
    }));
  }

  static readNames(github: FakeGithubGraphql): string[] {
    return github.callsTo('DashDefaultBranches').flatMap(({ variables }) =>
      Object.keys(variables)
        .filter((key) => key.startsWith('name'))
        .map(
          (key) =>
            `${String(variables[`owner${key.slice(4)}`])}/${String(variables[key])}`,
        ),
    );
  }
}

describe('GithubActiveRepositories the window', () => {
  it('reads the repositories pushed to in the window and the ones the viewer worked in, not the dormant rest', async () => {
    const github = new FakeGithubGraphql()
      .withEmptyActivity()
      .withInstalledRepositories([
        ...InstalledRepositories.dormant(138),
        ...InstalledRepositories.pushed({ count: 12, prefix: 'active' }),
      ])
      .on({
        operation: 'DashActivity',
        reply: () => ({
          data: {
            review: page({ nodes: [] }),
            authored: page({
              nodes: [
                pullRequestNode({
                  number: 1,
                  author: 'octocat',
                  fullName: 'acme/touched',
                }),
              ],
            }),
            assigned: page({ nodes: [] }),
            merged: page({ nodes: [] }),
          },
        }),
      });

    const activity = await github.feed().read(query);

    const names = InstalledRepositories.readNames(github);
    expect(names).toHaveLength(13);
    expect(names).toContain('acme/touched');
    expect(names.filter((name) => name.includes('active-'))).toHaveLength(12);
    expect(names.some((name) => name.includes('dormant'))).toBe(false);
    expect(github.callsTo('DashDefaultBranches')).toHaveLength(2);
    expect(github.callsTo('DashReleases')).toHaveLength(2);
    expect(github.repositoryPages).toEqual([1, 2]);
    expect(activity.truncated).toBe(false);
  });

  it('reads the hundred most recently active and reports the rest as dropped', async () => {
    const github = new FakeGithubGraphql()
      .withEmptyActivity()
      .withInstalledRepositories(
        InstalledRepositories.pushed({
          count: 120,
          prefix: 'active',
          newestFirst: false,
        }),
      );

    const activity = await github.feed().read(query);

    const names = InstalledRepositories.readNames(github);
    expect(names).toHaveLength(100);
    expect(names[0]).toBe('acme/active-119');
    expect(names).not.toContain('acme/active-0');
    expect(github.callsTo('DashDefaultBranches')).toHaveLength(10);
    expect(github.callsTo('DashReleases')).toHaveLength(10);
    expect(activity.truncated).toBe(true);
  });
});

describe('GithubActiveRepositories ordering and the cap', () => {
  it('orders repositories by their latest push, and leaves archived and never pushed ones out', async () => {
    const github = new FakeGithubGraphql()
      .withEmptyActivity()
      .withInstalledRepositories([
        { fullName: 'acme/older', pushedAt: '2026-11-10T00:00:00Z' },
        { fullName: 'acme/newest', pushedAt: '2026-11-26T11:30:00Z' },
        {
          fullName: 'acme/archived',
          pushedAt: '2026-11-26T11:45:00Z',
          archived: true,
        },
        { fullName: 'acme/never-pushed', pushedAt: null },
        { fullName: 'acme/middle', pushedAt: '2026-11-20T00:00:00Z' },
      ]);

    await github.feed().read(query);

    expect(InstalledRepositories.readNames(github)).toEqual([
      'acme/newest',
      'acme/middle',
      'acme/older',
    ]);
  });
});

describe('GithubActiveRepositories the repository list itself', () => {
  it('marks the read truncated when the repository list passes its page cap', async () => {
    const github = new FakeGithubGraphql()
      .withEmptyActivity()
      .onRepositories((pageNumber) => ({
        body: {
          total_count: 5000,
          repositories: Array.from({ length: 100 }, (_, index) =>
            FakeGithubGraphql.listed({
              id: pageNumber * 1000 + index,
              fullName: `acme/dormant-${pageNumber}-${index}`,
              archived: false,
              pushedAt: '2026-09-01T00:00:00Z',
            }),
          ),
        },
      }));

    const activity = await github.feed().read(query);

    expect(github.repositoryPages).toHaveLength(10);
    expect(activity.truncated).toBe(true);
  });

  it('reads every active repository when the pages are smaller than the requested size', async () => {
    const repositories = InstalledRepositories.pushed({
      count: 70,
      prefix: 'busy',
    });
    const github = new FakeGithubGraphql()
      .withEmptyActivity()
      .onRepositories((pageNumber) => ({
        body: {
          total_count: repositories.length,
          repositories: repositories
            .slice((pageNumber - 1) * 30, pageNumber * 30)
            .map((repository, index) =>
              FakeGithubGraphql.listed({
                id: pageNumber * 1000 + index,
                fullName: repository.fullName,
                archived: false,
                pushedAt: repository.pushedAt,
              }),
            ),
        },
      }));

    const activity = await github.feed().read(query);

    expect(github.repositoryPages).toHaveLength(3);
    expect(InstalledRepositories.readNames(github)).toHaveLength(70);
    expect(activity.truncated).toBe(false);
  });

  it('fails the whole read when GitHub rate limits the repository list', async () => {
    const github = new FakeGithubGraphql()
      .withEmptyActivity()
      .onRepositories(() => ({
        status: 403,
        body: { message: 'You have exceeded a secondary rate limit.' },
      }));

    await expect(github.feed().read(query)).rejects.toThrow(/secondary rate/u);
    expect(github.callsTo('DashDefaultBranches')).toEqual([]);
  });
});

describe('GithubActiveRepositories repositories kept whatever their activity', () => {
  it('reads a dormant repository whose default branch was failing at the last read', async () => {
    const github = new FakeGithubGraphql()
      .withEmptyActivity()
      .withInstalledRepositories([
        ...InstalledRepositories.dormant(3),
        ...InstalledRepositories.pushed({ count: 2, prefix: 'active' }),
      ]);

    const activity = await github
      .feed()
      .read({ ...query, failingRepositories: ['acme/dormant-1'] });

    const names = InstalledRepositories.readNames(github);
    expect(names).toHaveLength(3);
    expect(names[0]).toBe('acme/dormant-1');
    expect(activity.repositories.map(({ fullName }) => fullName)).toContain(
      'acme/dormant-1',
    );
    expect(activity.truncated).toBe(false);
  });

  it('reads a watched repository whatever its activity', async () => {
    const github = new FakeGithubGraphql()
      .withEmptyActivity()
      .withInstalledRepositories(InstalledRepositories.dormant(3));

    await github
      .feed()
      .read({ ...query, watchedRepositories: ['acme/dormant-2'] });

    expect(InstalledRepositories.readNames(github)).toEqual(['acme/dormant-2']);
    expect(github.callsTo('DashReleases')).toHaveLength(1);
  });
});

describe('GithubActiveRepositories repositories no longer failing', () => {
  it('stops reading a dormant repository once its default branch is no longer failing', async () => {
    const failing = new FakeGithubGraphql()
      .withEmptyActivity()
      .withInstalledRepositories(InstalledRepositories.dormant(3));
    await failing
      .feed()
      .read({ ...query, failingRepositories: ['acme/dormant-0'] });
    expect(InstalledRepositories.readNames(failing)).toEqual([
      'acme/dormant-0',
    ]);

    const green = new FakeGithubGraphql()
      .withEmptyActivity()
      .withInstalledRepositories(InstalledRepositories.dormant(3));
    await green.feed().read(query);

    expect(InstalledRepositories.readNames(green)).toEqual([]);
  });
});

describe('GithubActiveRepositories kept repositories under the cap', () => {
  it('puts watched and failing repositories ahead of the most recently active ones under the cap', async () => {
    const github = new FakeGithubGraphql()
      .withEmptyActivity()
      .withInstalledRepositories([
        ...InstalledRepositories.dormant(2),
        ...InstalledRepositories.pushed({
          count: 120,
          prefix: 'active',
          newestFirst: false,
        }),
      ]);

    const activity = await github.feed().read({
      ...query,
      watchedRepositories: ['acme/dormant-0'],
      failingRepositories: ['acme/dormant-1'],
    });

    const names = InstalledRepositories.readNames(github);
    expect(names).toHaveLength(100);
    expect(names.slice(0, 3)).toEqual([
      'acme/dormant-0',
      'acme/dormant-1',
      'acme/active-119',
    ]);
    expect(activity.truncated).toBe(true);
  });
});
