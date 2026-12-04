import { GuestTokenRejectedError } from '@dash/integrations-core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  adaId,
  fixedNow,
  GithubFeedFixtures,
  guestId,
} from '#src/github-feed/__tests__/support/github-feed-fixtures.ts';
import { GithubFeedHarness } from '#src/github-feed/__tests__/support/github-feed-harness.ts';
import { InMemoryWatchedChecks } from '#src/github-feed/__tests__/support/in-memory-watched-checks.ts';
import {
  FakeGuestActivityFeed,
  FakeGuestTokens,
  guestFixtureToken,
} from '#src/github-feed/__tests__/support/guest-github-support.ts';
import {
  ConnectorUnknownError,
  GuestTokenUnreadableError,
} from '#src/github-feed/errors.ts';
import { GuestGithubSource } from '#src/github-feed/services/guest-github-source/guest-github-source.ts';

class Source {
  readonly feed = new FakeGuestActivityFeed();
  readonly tokens = new FakeGuestTokens();
  readonly watchedChecks = new InMemoryWatchedChecks();
  readonly source = new GuestGithubSource({
    feed: this.feed,
    tokens: this.tokens,
    watchedChecks: this.watchedChecks,
  });

  constructor() {
    this.tokens.tokens.set(guestId, {
      organization: 'acme',
      viewerLogin: 'ada',
      token: guestFixtureToken,
    });
  }

  static target() {
    return GithubFeedFixtures.target({
      connectionId: guestId,
      kind: 'guest',
      installationId: null,
      connectedBy: adaId,
    });
  }
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: fixedNow });
});

afterEach(() => {
  vi.useRealTimers();
});

describe('GuestGithubSource', () => {
  it('reads the organization with the token the connecting person gave, as the account it acts as', async () => {
    const { source, feed } = new Source();

    const snapshot = await source.read(Source.target());

    expect(feed.queries).toEqual([
      {
        connectionId: guestId,
        organization: 'acme',
        token: guestFixtureToken,
        since: '2026-11-24T12:00:00.000Z',
      },
    ]);
    expect(snapshot.viewerLogin).toBe('ada');
    expect(snapshot.records.pullRequests).toHaveLength(2);
    expect(snapshot.records.issues.map(({ nodeId }) => nodeId)).toEqual([
      'I_5',
    ]);
    expect(snapshot.truncated).toBe(false);
  });
});

describe('GuestGithubSource default branches', () => {
  it('asks for no default branch when the person watches nothing in the organization', async () => {
    const { source, feed, watchedChecks } = new Source();
    await watchedChecks.addRule({
      userId: adaId,
      repository: 'other-org/*',
      pattern: '*',
    });
    await watchedChecks.setOverride({
      userId: adaId,
      repository: 'other-org/app',
      checkName: 'build',
      mode: 'watch',
    });

    await source.read(Source.target());

    expect(feed.queries[0]?.defaultBranches).toBeUndefined();
  });

  it('asks for the default branches a rule or a watched repository names in the organization', async () => {
    const { source, feed, watchedChecks } = new Source();
    await watchedChecks.addRule({
      userId: adaId,
      repository: 'shop-*',
      pattern: '*',
    });
    await watchedChecks.setOverride({
      userId: adaId,
      repository: 'acme/app',
      checkName: 'build',
      mode: 'watch',
    });

    await source.read({
      ...Source.target(),
      failingRepositories: ['acme/shop-api', 'other-org/shop-web'],
    });

    const watch = feed.queries[0]?.defaultBranches;
    expect(watch?.watched).toEqual(['acme/app']);
    expect(watch?.failing).toEqual(['acme/shop-api']);
    expect(watch?.covers?.('acme/shop-api')).toBe(true);
    expect(watch?.covers?.('acme/app')).toBe(false);
  });
});

describe('GuestGithubSource default branch records', () => {
  it('lets the passing workflows of a default branch clear a break, as an installation’s read does', async () => {
    const { source, feed } = new Source();
    feed.activity = {
      ...feed.activity,
      defaultBranches: [
        {
          repositoryId: 'R_app',
          branch: 'main',
          headSha: 'main-head',
          state: 'success',
          checksTruncated: false,
          passedWorkflows: ['ci'],
        },
      ],
    };

    const snapshot = await source.read(Source.target());

    expect(snapshot.passedWorkflows).toEqual([
      { repositoryNodeId: 'R_app', workflowName: 'ci' },
    ]);
    expect(snapshot.records.repositories[0]).toMatchObject({
      defaultBranchState: 'success',
    });
  });
});

describe('GuestGithubSource releases and merges', () => {
  it('stores the releases and merged pull requests of a guest read as an installation’s read does, and what the release reads saw', async () => {
    const { source, feed } = new Source();
    feed.activity = {
      ...feed.activity,
      mergedPullRequests: [
        GithubFeedFixtures.mergedPullRequest({
          number: 9,
          mergedAt: '2026-11-26T10:00:00Z',
        }),
      ],
      releases: [
        GithubFeedFixtures.release({
          id: 'v1',
          publishedAt: '2026-11-26T09:00:00Z',
        }),
      ],
      releaseReads: [
        {
          repositoryId: 'R_app',
          exhaustive: true,
          returnedIds: ['REL_v1'],
          oldestCreatedAt: '2026-11-26T09:00:00Z',
        },
      ],
    };

    const snapshot = await source.read(Source.target());

    expect(snapshot.records.pullRequests).toContainEqual(
      expect.objectContaining({ state: 'merged' }),
    );
    expect(snapshot.records.releases.map(({ nodeId }) => nodeId)).toEqual([
      'REL_v1',
    ]);
    expect(snapshot.releaseReads).toEqual([
      {
        repositoryNodeId: 'R_app',
        exhaustive: true,
        returnedIds: ['REL_v1'],
        oldestCreatedAt: '2026-11-26T09:00:00.000Z',
      },
    ]);
  });
});

describe('GuestGithubSource default branch notice', () => {
  it('passes on what the read says of how far it reached into the watched repositories', async () => {
    const { source, feed } = new Source();
    feed.activity = {
      ...feed.activity,
      defaultBranchNotice:
        'Dash reads at most 30 repositories per sync for acme; 3 more matched your watch rules.',
    };

    const snapshot = await source.read(Source.target());

    expect(snapshot.defaultBranchNotice).toContain('3 more matched');
  });
});

describe('GuestGithubSource review bot', () => {
  it('records the review bot’s verdict and each pull request’s size', async () => {
    const { source, feed } = new Source();
    feed.activity = {
      ...GithubFeedFixtures.reviewedActivity(),
      viewerLogin: 'ada',
      defaultBranchNotice: null,
    };

    const snapshot = await source.read(Source.target());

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

describe('GuestGithubSource tokens', () => {
  it('keeps the token out of what it stores', async () => {
    const { source } = new Source();

    const snapshot = await source.read(Source.target());

    expect(JSON.stringify(snapshot)).not.toContain(guestFixtureToken);
  });

  it('says a connection with no connecting person, or a token that no longer opens, cannot be read', async () => {
    const { source, tokens } = new Source();
    tokens.tokens.clear();

    await expect(source.read(Source.target())).rejects.toBeInstanceOf(
      GuestTokenUnreadableError,
    );
    await expect(
      source.read({ ...Source.target(), connectedBy: null }),
    ).rejects.toBeInstanceOf(ConnectorUnknownError);
  });
});

describe('GuestGithubSource in the reconcile', () => {
  it('stores what the guest read found, so the feed shows it beside the installation’s', async () => {
    const harness = new GithubFeedHarness({ guests: true });
    harness.records.add(Source.target());
    harness.guestTokens.tokens.set(guestId, {
      organization: 'acme',
      viewerLogin: 'ada',
      token: guestFixtureToken,
    });

    const outcome = await harness.module.reconcile.syncConnection({
      connectionId: guestId,
    });

    expect(outcome).toMatchObject({ status: 'synced' });
    expect(harness.records.syncs.get(guestId)).toMatchObject({
      viewerLogin: 'ada',
      lastError: null,
    });
    expect(harness.guestFeed.queries).toHaveLength(1);
    expect(harness.feed.queries).toEqual([]);
  });

  it('records that GitHub no longer accepts the token, without saying anything of it', async () => {
    const harness = new GithubFeedHarness({ guests: true });
    harness.records.add(Source.target());
    harness.guestTokens.tokens.set(guestId, {
      organization: 'acme',
      viewerLogin: 'ada',
      token: guestFixtureToken,
    });
    harness.guestFeed.failure = new GuestTokenRejectedError({
      provider: 'github',
      cause: new Error(`Bad credentials ${guestFixtureToken}`),
    });

    const outcome = await harness.module.reconcile.syncConnection({
      connectionId: guestId,
    });

    expect(outcome).toMatchObject({ status: 'failed' });
    expect(harness.records.syncs.get(guestId)?.lastError).toBe(
      'GitHub no longer accepts your token for this organization. Add a new one in Settings › GitHub.',
    );
    expect(JSON.stringify([...harness.records.syncs.values()])).not.toContain(
      guestFixtureToken,
    );
  });
});

describe('GuestGithubSource connections by kind', () => {
  it('reads guest connections only on the guest schedule, and owned ones only on the owned one', async () => {
    const harness = new GithubFeedHarness({ guests: true });
    harness.records.add(GithubFeedFixtures.target());
    harness.records.add(Source.target());

    expect(
      await harness.module.reconcile.dueConnectionIds({ kinds: ['guest'] }),
    ).toEqual([guestId]);
    expect(
      await harness.module.reconcile.dueConnectionIds({ kinds: ['owned'] }),
    ).toHaveLength(1);
    expect(await harness.module.reconcile.dueConnectionIds()).toHaveLength(2);
  });

  it('leaves guest connections unread without the guest token secret', async () => {
    const harness = new GithubFeedHarness();
    harness.records.add(Source.target());

    expect(
      await harness.module.reconcile.syncConnection({ connectionId: guestId }),
    ).toEqual({ status: 'skipped' });
    expect(harness.guestFeed.queries).toEqual([]);
  });
});
