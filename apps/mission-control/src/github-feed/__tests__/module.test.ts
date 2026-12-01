import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  adaId,
  fixedNow,
  GithubFeedFixtures,
  ownedId,
} from '#src/github-feed/__tests__/support/github-feed-fixtures.ts';
import type { GithubFeedHarness } from '#src/github-feed/__tests__/support/github-feed-harness.ts';
import { ServedGithubFeed } from '#src/github-feed/__tests__/support/served-github-feed.ts';
import { githubFeedSyncedEventType } from '#src/github-feed/contracts/github-feed-live-events.ts';
import { LiveGithubFeedAnnouncement } from '#src/github-feed/services/github-feed-announcement/github-feed-announcement.ts';

class WebhookRead {
  static async run(harness: GithubFeedHarness): Promise<void> {
    const outcome = await harness.module.reconcile.syncConnection({
      connectionId: ownedId,
    });
    new LiveGithubFeedAnnouncement({
      liveEvents: harness.liveEvents,
    }).announce({ connectionId: ownedId, outcome });
  }
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: fixedNow });
});

afterEach(async () => {
  await ServedGithubFeed.stopAll();
  vi.useRealTimers();
});

describe('a pull request merged while the feed shows it open', () => {
  it('is served as merged by the read the merge triggers, and that read tells the person to reload the feed', async () => {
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
    await WebhookRead.run(harness);
    const after = await ServedGithubFeed.feedOf(harness, adaId);

    expect(after.myPullRequests).toEqual([]);
    expect(after.recentMerges.map(({ id }) => id)).toEqual(['PR_2']);
    expect(harness.published).toEqual([
      {
        type: githubFeedSyncedEventType,
        audience: { kind: 'person', userId: adaId },
        data: { connectionId: ownedId },
      },
    ]);
  });
});
