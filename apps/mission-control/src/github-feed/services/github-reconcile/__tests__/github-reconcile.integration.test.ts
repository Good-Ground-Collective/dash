import { TrackerRateLimitedError } from '@dash/integrations-core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  adaId,
  fixedNow,
  GithubFeedFixtures,
  ownedId,
} from '#src/github-feed/__tests__/support/github-feed-fixtures.ts';
import { GithubFeedHarness } from '#src/github-feed/__tests__/support/github-feed-harness.ts';

class Reconciling {
  static async linked(): Promise<GithubFeedHarness> {
    const harness = await new GithubFeedHarness().link({
      userId: adaId,
      login: 'ada',
    });
    harness.records.add(GithubFeedFixtures.target());
    return harness;
  }
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: fixedNow });
});

afterEach(() => {
  vi.useRealTimers();
});

const resetAt = new Date('2026-11-26T13:00:00Z');
const rateLimitMessage =
  'GitHub’s rate limit for this connection is used up; Dash reads again after 13:00 UTC.';

describe('GithubReconcile rate limit', () => {
  it('records the reset time as a specific failure and keeps the rows the last good read stored', async () => {
    const harness = await Reconciling.linked();
    await harness.module.reconcile.syncConnection({ connectionId: ownedId });
    harness.feed.failure = new TrackerRateLimitedError({
      provider: 'github',
      resetAt,
      cause: Object.assign(new Error('API rate limit exceeded for 42'), {
        status: 403,
      }),
    });

    const outcome = await harness.module.reconcile.syncConnection({
      connectionId: ownedId,
    });

    const sync = harness.records.syncs.get(ownedId);
    expect(outcome.status).toBe('failed');
    expect(sync).toMatchObject({
      lastError: rateLimitMessage,
      rateLimitedUntil: resetAt,
      lastSyncedAt: fixedNow,
    });
    expect(sync?.records?.pullRequests).toHaveLength(2);
  });

  it('pauses a connection whose read left under 500 points, keeping what that read stored', async () => {
    const harness = await Reconciling.linked();
    harness.feed.activity = {
      ...GithubFeedFixtures.activity(),
      cost: { points: 41, remaining: 450, resetAt: resetAt.toISOString() },
      readAgainAfter: resetAt.toISOString(),
    };

    const outcome = await harness.module.reconcile.syncConnection({
      connectionId: ownedId,
    });

    const sync = harness.records.syncs.get(ownedId);
    expect(outcome).toMatchObject({ status: 'synced' });
    expect(sync).toMatchObject({
      lastError: rateLimitMessage,
      rateLimitedUntil: resetAt,
      lastSyncedAt: fixedNow,
    });
    expect(sync?.records?.pullRequests).toHaveLength(2);
  });
});

describe('GithubReconcile rate limit pause', () => {
  it('does not call GitHub for a paused connection before the reset time', async () => {
    const harness = await Reconciling.linked();
    harness.feed.failure = new TrackerRateLimitedError({
      provider: 'github',
      resetAt,
    });
    await harness.module.reconcile.syncConnection({ connectionId: ownedId });
    harness.feed.failure = null;
    const reads = harness.feed.queries.length;

    vi.setSystemTime(new Date(resetAt.getTime() - 1000));
    const outcome = await harness.module.reconcile.syncConnection({
      connectionId: ownedId,
    });

    expect(outcome).toEqual({ status: 'skipped' });
    expect(harness.feed.queries).toHaveLength(reads);
    expect(harness.records.syncs.get(ownedId)?.lastError).toBe(
      rateLimitMessage,
    );
  });

  it('reads again at the reset time and clears the pause after a good read', async () => {
    const harness = await Reconciling.linked();
    harness.feed.failure = new TrackerRateLimitedError({
      provider: 'github',
      resetAt,
    });
    await harness.module.reconcile.syncConnection({ connectionId: ownedId });
    harness.feed.failure = null;

    vi.setSystemTime(resetAt);
    const outcome = await harness.module.reconcile.syncConnection({
      connectionId: ownedId,
    });

    expect(outcome).toMatchObject({ status: 'synced' });
    expect(harness.records.syncs.get(ownedId)).toMatchObject({
      lastError: null,
      rateLimitedUntil: null,
      lastSyncedAt: resetAt,
    });
  });

  it('ends a pause when a later failure is not a rate limit', async () => {
    const harness = await Reconciling.linked();
    harness.feed.failure = new TrackerRateLimitedError({
      provider: 'github',
      resetAt,
    });
    await harness.module.reconcile.syncConnection({ connectionId: ownedId });
    harness.feed.failure = Object.assign(new Error('Bad gateway'), {
      status: 502,
    });

    vi.setSystemTime(resetAt);
    await harness.module.reconcile.syncConnection({ connectionId: ownedId });

    expect(harness.records.syncs.get(ownedId)).toMatchObject({
      lastError: 'GitHub answered 502. Dash tries again at the next sync.',
      rateLimitedUntil: null,
    });
  });
});
