import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { InMemoryWatchedChecks } from '#src/github-feed/__tests__/support/in-memory-watched-checks.ts';
import { InMemoryLinkedAccountRepository } from '#src/connections/__tests__/support/in-memory-connections.ts';
import {
  adaId,
  FakeActivityFeed,
  fixedNow,
  GithubFeedFixtures,
} from '#src/github-feed/__tests__/support/github-feed-fixtures.ts';
import {
  ConnectionNotReadableError,
  ViewerNotLinkedError,
} from '#src/github-feed/errors.ts';
import { OwnedGithubSource } from '#src/github-feed/services/owned-github-source/owned-github-source.ts';

class Source {
  readonly feed = new FakeActivityFeed();
  readonly linkedAccounts = new InMemoryLinkedAccountRepository();
  readonly watchedChecks = new InMemoryWatchedChecks();
  readonly source = new OwnedGithubSource({
    feed: this.feed,
    linkedAccounts: this.linkedAccounts,
    watchedChecks: this.watchedChecks,
  });

  async watch(props: {
    repository: string;
    checkName?: string;
    mode?: 'watch' | 'ignore';
    userId?: string;
  }): Promise<void> {
    await this.watchedChecks.setOverride({
      userId: props.userId ?? adaId,
      repository: props.repository,
      checkName: props.checkName ?? 'ci',
      mode: props.mode ?? 'watch',
    });
  }

  async linked(login: string): Promise<this> {
    await this.linkedAccounts.save({
      userId: adaId,
      account: {
        provider: 'github',
        externalId: '1',
        url: `https://github.com/${login}`,
        login,
        kind: 'user',
      },
      sealedAccessToken: 'sealed',
      accessTokenExpiresAt: null,
      sealedRefreshToken: null,
      refreshTokenExpiresAt: null,
    });
    return this;
  }
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: fixedNow });
});

afterEach(() => {
  vi.useRealTimers();
});

describe('OwnedGithubSource', () => {
  it('reads the installation for the login the connecting person linked', async () => {
    const { source, feed } = await new Source().linked('ada');

    const snapshot = await source.read(GithubFeedFixtures.target());

    expect(feed.queries).toEqual([
      {
        installationId: '42',
        account: { login: 'acme', kind: 'organization' },
        viewerLogin: 'ada',
        activeSince: '2026-10-27T12:00:00.000Z',
        since: '2026-11-24T12:00:00.000Z',
        watchedRepositories: [],
        failingRepositories: [],
      },
    ]);
    expect(snapshot.viewerLogin).toBe('ada');
    expect(snapshot.records.issues.map(({ nodeId }) => nodeId)).toEqual([
      'I_5',
    ]);
  });
});

describe('OwnedGithubSource review bot', () => {
  it('records the review bot’s verdict and each pull request’s size', async () => {
    const { source, feed } = await new Source().linked('ada');
    feed.activity = GithubFeedFixtures.reviewedActivity();

    const snapshot = await source.read(GithubFeedFixtures.target());

    expect(snapshot.records.reviewBotReviews).toEqual([
      {
        pullRequestNodeId: 'PR_1',
        reviewerLogin: 'ggc-flight-rules-review',
        headSha: 'sha1',
        state: 'approved',
        submittedAt: '2026-11-26T11:00:00.000Z',
      },
    ]);
    expect(snapshot.records.pullRequests[0]).toMatchObject({
      additions: 12,
      deletions: 3,
      changedFiles: 2,
    });
  });
});

describe('OwnedGithubSource kept repositories', () => {
  it('asks for the failing repositories of the target whatever their activity', async () => {
    const { source, feed } = await new Source().linked('ada');

    await source.read(
      GithubFeedFixtures.target({
        failingRepositories: ['acme/nightly', 'acme/legacy'],
      }),
    );

    expect(feed.queries[0]?.failingRepositories).toEqual([
      'acme/nightly',
      'acme/legacy',
    ]);
  });

  it('asks for the repositories the connecting person watches in the account, and no others', async () => {
    const source = await new Source().linked('ada');
    await source.watch({ repository: 'acme/nightly', checkName: 'ci' });
    await source.watch({ repository: 'acme/nightly', checkName: 'lint' });
    await source.watch({ repository: 'acme/muted', mode: 'ignore' });
    await source.watch({ repository: 'other/elsewhere' });
    await source.watch({ repository: 'acme/theirs', userId: 'someone-else' });

    await source.source.read(GithubFeedFixtures.target());

    expect(source.feed.queries[0]?.watchedRepositories).toEqual([
      'acme/nightly',
    ]);
  });

  it('passes on what the read spent of GitHub’s budget and when to read again', async () => {
    const { source, feed } = await new Source().linked('ada');
    feed.activity = {
      ...GithubFeedFixtures.activity(),
      cost: {
        points: 41,
        remaining: 450,
        resetAt: '2026-11-26T13:00:00Z',
      },
      readAgainAfter: '2026-11-26T13:00:00Z',
    };

    const snapshot = await source.read(GithubFeedFixtures.target());

    expect(snapshot.cost).toEqual({
      points: 41,
      remaining: 450,
      resetAt: '2026-11-26T13:00:00Z',
    });
    expect(snapshot.readAgainAfter).toBe('2026-11-26T13:00:00Z');
  });
});

describe('OwnedGithubSource refusals', () => {
  it('refuses when the connecting person has no linked GitHub account', async () => {
    const { source, feed } = new Source();

    await expect(source.read(GithubFeedFixtures.target())).rejects.toThrow(
      ViewerNotLinkedError,
    );
    expect(feed.queries).toEqual([]);
  });

  it('refuses a connection without an installation', async () => {
    const { source } = await new Source().linked('ada');

    await expect(
      source.read(GithubFeedFixtures.target({ installationId: null })),
    ).rejects.toThrow(ConnectionNotReadableError);
  });

  it('names the missing connector when nobody made the connection', async () => {
    const { source } = await new Source().linked('ada');

    await expect(
      source.read(GithubFeedFixtures.target({ connectedBy: null })),
    ).rejects.toThrow(/no connecting person/u);
  });
});
