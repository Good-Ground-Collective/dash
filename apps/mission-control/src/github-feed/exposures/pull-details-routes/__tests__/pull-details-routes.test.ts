import {
  GuestTokenRejectedError,
  GuestTokenUnavailableError,
  PullRequestForbiddenError,
  PullRequestNotFoundError,
  PullRequestRateLimitedError,
  TrackerRateLimitedError,
} from '@dash/integrations-core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { FakePullDetails } from '#src/github-feed/__tests__/support/pull-details/fake-pull-details.ts';
import {
  adaId,
  fixedNow,
  GithubFeedFixtures,
  graceId,
  guestId,
  ownedId,
} from '#src/github-feed/__tests__/support/github-feed-fixtures.ts';
import { GithubFeedHarness } from '#src/github-feed/__tests__/support/github-feed-harness.ts';
import { guestFixtureToken } from '#src/github-feed/__tests__/support/guest-github-support.ts';
import { ServedGithubFeed } from '#src/github-feed/__tests__/support/served-github-feed.ts';
import { pullDetailsSchema } from '#src/github-feed/contracts/pull-details/pull-details.ts';
import { pullDetailsLifetimeMs } from '#src/github-feed/services/pull-details-reader/pull-details-cache.ts';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: fixedNow });
});

afterEach(async () => {
  await ServedGithubFeed.stopAll();
  vi.useRealTimers();
});

class Served {
  static async pull(props: {
    harness: GithubFeedHarness;
    userId?: string | null;
    id?: string;
  }) {
    const userId = props.userId === undefined ? adaId : props.userId;
    return (await props.harness.start()).inject({
      url: `/integrations/github/pulls/${props.id ?? 'PR_1'}`,
      headers: userId === null ? {} : GithubFeedHarness.cookie(userId),
    });
  }

  /** Ada with a guest connection read once and no owned one. */
  static async guestOnly(): Promise<GithubFeedHarness> {
    const harness = await new GithubFeedHarness({ guests: true }).link({
      userId: adaId,
      login: 'ada',
    });
    ServedGithubFeed.track(harness);
    await Served.addGuest(harness);
    return harness;
  }

  static async addGuest(harness: GithubFeedHarness): Promise<void> {
    harness.guestTokens.tokens.set(guestId, {
      organization: 'acme',
      viewerLogin: 'ada',
      token: guestFixtureToken,
    });
    harness.records.add(
      GithubFeedFixtures.target({
        connectionId: guestId,
        kind: 'guest',
        installationId: null,
      }),
    );
    await harness.module.reconcile.syncConnection({ connectionId: guestId });
  }

  /** Ada with an owned and a guest connection that both read acme/app. */
  static async both(): Promise<GithubFeedHarness> {
    const harness = await new GithubFeedHarness({ guests: true }).link({
      userId: adaId,
      login: 'ada',
    });
    ServedGithubFeed.track(harness);
    harness.records.add(GithubFeedFixtures.target());
    await harness.module.reconcile.syncConnection({ connectionId: ownedId });
    await Served.addGuest(harness);
    return harness;
  }
}

describe('GET /integrations/github/pulls/:id', () => {
  it('needs a signed-in person', async () => {
    const harness = await ServedGithubFeed.synced();

    const response = await Served.pull({ harness, userId: null });

    expect(response.statusCode).toBe(401);
    expect(response.json()).toMatchObject({ code: 'SIGN_IN_REQUIRED' });
  });

  it('serves a pull request of an owned connection, read as that installation', async () => {
    const harness = await ServedGithubFeed.synced();

    const response = await Served.pull({ harness });

    expect(response.statusCode).toBe(200);
    expect(pullDetailsSchema.parse(response.json())).toEqual({
      ...FakePullDetails.details(),
      id: 'PR_1',
      connectionKind: 'owned',
      ticketLinks: { links: [], hasRules: false },
    });
    expect(harness.pullDetails.queries).toEqual([
      { installationId: '42', repository: 'acme/app', number: 1 },
    ]);
  });

  it('serves a pull request of a guest connection, read with the vault token', async () => {
    const harness = await Served.guestOnly();

    const response = await Served.pull({ harness, id: 'PR_2' });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      id: 'PR_2',
      connectionKind: 'guest',
    });
    expect(harness.guestPullDetails.queries).toEqual([
      {
        connectionId: guestId,
        token: guestFixtureToken,
        repository: 'acme/app',
        number: 2,
      },
    ]);
    expect(harness.pullDetails.queries).toEqual([]);
  });

  it('reads a pull request both kinds reach through the owned connection', async () => {
    const harness = await Served.both();

    const response = await Served.pull({ harness });

    expect(response.json()).toMatchObject({ connectionKind: 'owned' });
    expect(harness.pullDetails.queries).toHaveLength(1);
    expect(harness.guestPullDetails.queries).toEqual([]);
  });

  it('skips a suspended owned connection for the guest one', async () => {
    const harness = await Served.both();
    const owned = harness.records.targets.find(
      ({ connectionId }) => connectionId === ownedId,
    );
    if (owned !== undefined) {
      owned.suspended = true;
    }

    const response = await Served.pull({ harness });

    expect(response.json()).toMatchObject({ connectionKind: 'guest' });
    expect(harness.pullDetails.queries).toEqual([]);
  });
});

describe('GET /integrations/github/pulls/:id authorization', () => {
  it('answers 404 for an id no stored pull request has, without asking GitHub', async () => {
    const harness = await ServedGithubFeed.synced();

    const response = await Served.pull({ harness, id: 'PR_999' });

    expect(response.statusCode).toBe(404);
    expect(response.json()).toMatchObject({ code: 'PULL_REQUEST_NOT_FOUND' });
    expect(harness.pullDetails.queries).toEqual([]);
  });

  it('answers 404 for a pull request of a connection another person made, without asking GitHub', async () => {
    const harness = await ServedGithubFeed.synced();

    const response = await Served.pull({ harness, userId: graceId });

    expect(response.statusCode).toBe(404);
    expect(response.json()).toMatchObject({ code: 'PULL_REQUEST_NOT_FOUND' });
    expect(harness.pullDetails.queries).toEqual([]);
  });

  it('answers 404 when GitHub no longer has the pull request', async () => {
    const harness = await ServedGithubFeed.synced();
    harness.pullDetails.failure = new PullRequestNotFoundError({
      repository: 'acme/app',
      number: 1,
    });

    const response = await Served.pull({ harness });

    expect(response.statusCode).toBe(404);
    expect(response.json()).toMatchObject({ code: 'PULL_REQUEST_NOT_FOUND' });
  });
});

describe('GET /integrations/github/pulls/:id failures', () => {
  it('answers 403 when GitHub says the connection may not read pull requests', async () => {
    const harness = await ServedGithubFeed.synced();
    harness.pullDetails.failure = new PullRequestForbiddenError({
      repository: 'acme/app',
    });

    const response = await Served.pull({ harness });

    expect(response.statusCode).toBe(403);
    expect(response.json()).toMatchObject({ code: 'PULL_REQUEST_FORBIDDEN' });
  });

  it('answers 429 when GitHub is limiting the App', async () => {
    const harness = await ServedGithubFeed.synced();
    harness.pullDetails.failure = new PullRequestRateLimitedError({
      repository: 'acme/app',
      resetAt: fixedNow,
    });

    const response = await Served.pull({ harness });

    expect(response.statusCode).toBe(429);
    expect(response.json()).toMatchObject({
      code: 'PULL_REQUEST_RATE_LIMITED',
    });
  });
});

describe('GET /integrations/github/pulls/:id guest failures', () => {
  it('answers 429 when GitHub is limiting a guest token', async () => {
    const harness = await Served.guestOnly();
    harness.guestPullDetails.failure = new TrackerRateLimitedError({
      provider: 'github',
      resetAt: fixedNow,
    });

    const response = await Served.pull({ harness });

    expect(response.statusCode).toBe(429);
    expect(response.json()).toMatchObject({
      code: 'PULL_REQUEST_RATE_LIMITED',
    });
  });

  it('answers 403 when GitHub rejects the guest token', async () => {
    const harness = await Served.guestOnly();
    harness.guestPullDetails.failure = new GuestTokenRejectedError({
      provider: 'github',
    });

    const response = await Served.pull({ harness });

    expect(response.statusCode).toBe(403);
    expect(response.json()).toMatchObject({ code: 'GUEST_TOKEN_REJECTED' });
  });

  it('answers 503 when GitHub is unavailable for a guest token', async () => {
    const harness = await Served.guestOnly();
    harness.guestPullDetails.failure = new GuestTokenUnavailableError({
      provider: 'github',
    });

    const response = await Served.pull({ harness });

    expect(response.statusCode).toBe(503);
    expect(response.json()).toMatchObject({ code: 'PULL_REQUEST_UNAVAILABLE' });
  });

  it('answers 403 when GitHub says the guest token may not read pull requests', async () => {
    const harness = await Served.guestOnly();
    harness.guestPullDetails.failure = new PullRequestForbiddenError({
      repository: 'acme/app',
    });

    const response = await Served.pull({ harness });

    expect(response.statusCode).toBe(403);
    expect(response.json()).toMatchObject({ code: 'PULL_REQUEST_FORBIDDEN' });
  });

  it('answers 503 when the stored guest token no longer opens', async () => {
    const harness = await Served.guestOnly();
    harness.guestTokens.tokens.clear();

    const response = await Served.pull({ harness });

    expect(response.statusCode).toBe(503);
    expect(response.json()).toMatchObject({ code: 'GUEST_TOKEN_UNREADABLE' });
    expect(harness.guestPullDetails.queries).toEqual([]);
  });
});

describe('GET /integrations/github/pulls/:id caching', () => {
  it('reads GitHub once for a minute, then again', async () => {
    const harness = await ServedGithubFeed.synced();

    await Served.pull({ harness });
    vi.setSystemTime(fixedNow.getTime() + pullDetailsLifetimeMs - 1);
    await Served.pull({ harness });
    expect(harness.pullDetails.queries).toHaveLength(1);

    vi.setSystemTime(fixedNow.getTime() + pullDetailsLifetimeMs);
    await Served.pull({ harness });
    expect(harness.pullDetails.queries).toHaveLength(2);
  });

  it('does not hand held details to a person who may not read the pull request', async () => {
    const harness = await ServedGithubFeed.synced();
    await Served.pull({ harness });

    const response = await Served.pull({ harness, userId: graceId });

    expect(response.statusCode).toBe(404);
  });

  it('asks GitHub again after a refusal', async () => {
    const harness = await ServedGithubFeed.synced();
    harness.pullDetails.failure = new PullRequestForbiddenError({
      repository: 'acme/app',
    });
    await Served.pull({ harness });
    harness.pullDetails.failure = null;

    const response = await Served.pull({ harness });

    expect(response.statusCode).toBe(200);
    expect(harness.pullDetails.queries).toHaveLength(2);
  });
});

describe('GET /integrations/github/pulls/:id tickets', () => {
  it('links the tickets its connection has a rule for in the description', async () => {
    const harness = await ServedGithubFeed.synced();
    await harness.ticketLinkRules.add({
      connectionId: ownedId,
      prefix: 'OPS-',
      urlTemplate: 'https://tickets.example.com/ops/<num>',
    });
    harness.pullDetails.details = {
      ...FakePullDetails.details(),
      description: {
        body: 'Part of OPS-4.',
        bodyHtml: '<p>Part of OPS-4.</p>',
      },
    };

    const response = await Served.pull({ harness });

    expect(response.json()).toMatchObject({
      ticketLinks: {
        links: [
          {
            key: 'OPS-4',
            url: 'https://tickets.example.com/ops/4',
            host: 'tickets.example.com',
          },
        ],
        hasRules: true,
      },
    });
  });
});
