import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  adaId,
  fixedNow,
  GithubFeedFixtures,
  ownedId,
} from '#src/github-feed/__tests__/support/github-feed-fixtures.ts';
import type { GithubFeedHarness } from '#src/github-feed/__tests__/support/github-feed-harness.ts';
import { ServedGithubFeed } from '#src/github-feed/__tests__/support/served-github-feed.ts';

class WebhookRead {
  static async run(harness: GithubFeedHarness) {
    return harness.module.reconcile.syncConnection({ connectionId: ownedId });
  }
}

const anHourOn = new Date(fixedNow.getTime() + 3_600_000);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: fixedNow });
});

afterEach(async () => {
  await ServedGithubFeed.stopAll();
  vi.useRealTimers();
});

describe('a pull request merged while the feed shows it open', () => {
  it("is dropped from the person's pull requests and listed in recent merges by the next feed read", async () => {
    const harness = await ServedGithubFeed.synced();
    const before = await ServedGithubFeed.feedOf(harness, adaId);
    expect(before.myPullRequests.map(({ id }) => id)).toEqual(['PR_2']);
    expect(before.recentMerges).toEqual([]);

    harness.feed.activity = {
      ...GithubFeedFixtures.activity(),
      authoredPullRequests: [],
      mergedPullRequests: [
        GithubFeedFixtures.mergedPullRequest({
          number: 2,
          mergedAt: '2026-11-26T11:00:00Z',
        }),
      ],
    };
    vi.setSystemTime(new Date(fixedNow.getTime() + 60_000));
    const outcome = await WebhookRead.run(harness);
    const after = await ServedGithubFeed.feedOf(harness, adaId);

    expect(outcome).toEqual({ status: 'synced', connectedBy: adaId });
    expect(after.myPullRequests).toEqual([]);
    expect(after.recentMerges.map(({ id }) => id)).toEqual(['PR_2']);
  });
});

describe('a review request the person snoozed', () => {
  it('stays in the list with when the snooze ends', async () => {
    const harness = await ServedGithubFeed.synced();
    await harness.reviewSnoozes.snooze({
      userId: adaId,
      pullRequestId: 'PR_1',
      headSha: 'sha1',
      until: anHourOn,
      snoozedAt: fixedNow,
    });

    const feed = await ServedGithubFeed.feedOf(harness, adaId);

    expect(
      feed.reviewRequests.map(({ id, snoozedUntil }) => [id, snoozedUntil]),
    ).toEqual([['PR_1', anHourOn.toISOString()]]);
    expect(feed.myPullRequests[0]).not.toHaveProperty('snoozedUntil');
  });

  it('shows no snooze once it has ended', async () => {
    const harness = await ServedGithubFeed.synced();
    await harness.reviewSnoozes.snooze({
      userId: adaId,
      pullRequestId: 'PR_1',
      headSha: 'sha1',
      until: new Date(fixedNow.getTime() - 1000),
      snoozedAt: fixedNow,
    });

    const feed = await ServedGithubFeed.feedOf(harness, adaId);

    expect(feed.reviewRequests[0]?.snoozedUntil).toBeNull();
  });

  it('shows no snooze once the pull request has a new head', async () => {
    const harness = await ServedGithubFeed.synced();
    await harness.reviewSnoozes.snooze({
      userId: adaId,
      pullRequestId: 'PR_1',
      headSha: 'older',
      until: anHourOn,
      snoozedAt: fixedNow,
    });

    const feed = await ServedGithubFeed.feedOf(harness, adaId);

    expect(feed.reviewRequests[0]?.snoozedUntil).toBeNull();
  });
});

describe('a push ends a snooze for good', () => {
  it('forgets the snooze, so going back to the snoozed commit does not bring it back', async () => {
    const harness = await ServedGithubFeed.synced();
    await harness.reviewSnoozes.snooze({
      userId: adaId,
      pullRequestId: 'PR_1',
      headSha: 'older',
      until: anHourOn,
      snoozedAt: fixedNow,
    });

    await ServedGithubFeed.feedOf(harness, adaId);

    expect(
      await harness.reviewSnoozes.activeFor({ userId: adaId, now: fixedNow }),
    ).toEqual([]);
  });

  it('keeps a snooze for a pull request the feed does not show', async () => {
    const harness = await ServedGithubFeed.synced();
    await harness.reviewSnoozes.snooze({
      userId: adaId,
      pullRequestId: 'PR_GONE',
      headSha: 'older',
      until: anHourOn,
      snoozedAt: fixedNow,
    });

    await ServedGithubFeed.feedOf(harness, adaId);

    expect(
      await harness.reviewSnoozes.activeFor({ userId: adaId, now: fixedNow }),
    ).toHaveLength(1);
  });
});

describe('the diff of a pull request the feed holds', () => {
  it('is read through the GitHub integration, with the head the feed has stored', async () => {
    const harness = await ServedGithubFeed.synced();

    const { target, diff } = await harness.module.pullDiffs.read({
      userId: adaId,
      nodeId: 'PR_1',
      maxBytes: 5000,
    });

    expect(target).toMatchObject({ connectionId: ownedId, headSha: 'sha1' });
    expect(diff).toEqual(harness.pullDiff.diff);
    expect(diff.headSha).toBe('f00dcafe');
    expect(diff.headSha).not.toBe(target.headSha);
    expect(harness.pullDiff.queries).toMatchObject([
      { number: 1, maxBytes: 5000 },
    ]);
  });
});

describe('GET /integrations/github/feed when forgetting moved snoozes fails', () => {
  it('still serves the assembled feed', async () => {
    const harness = await ServedGithubFeed.synced();
    const expected = await ServedGithubFeed.feedOf(harness, adaId);
    vi.spyOn(harness.reviewSnoozes, 'forgetMoved').mockRejectedValue(
      new Error('database unavailable'),
    );

    const feed = await ServedGithubFeed.feedOf(harness, adaId);

    expect(harness.reviewSnoozes.forgetMoved).toHaveBeenCalled();
    expect(feed).toEqual(expected);
  });
});
