import { describe, expect, it } from 'vitest';

import {
  adaId,
  GithubFeedFixtures,
  guestId,
  ownedId,
} from '#src/github-feed/__tests__/support/github-feed-fixtures.ts';
import type { ConnectionRecords } from '#src/github-feed/repositories/github-records/github-record-reader.ts';
import { ActivityRecords } from '#src/github-feed/services/activity-records/activity-records.ts';
import { SnoozedReviewRequests } from '#src/github-feed/services/review-snoozes/snoozed-review-requests.ts';
import { GithubFeedAssembly } from '#src/github-feed/services/github-feed-assembly/github-feed-assembly.ts';

const until = new Date('2026-11-27T09:00:00.000Z');

class Reads {
  static owned(): ConnectionRecords {
    return {
      connectionId: ownedId,
      kind: 'owned',
      accountLogin: 'acme',
      accountKind: 'organization',
      connectedBy: adaId,
      viewerLogin: 'ada',
      lastSyncedAt: '2026-11-26T12:00:00.000Z',
      lastError: null,
      truncated: false,
      defaultBranchNotice: null,
      records: ActivityRecords.from({
        activity: GithubFeedFixtures.activity(),
        viewerLogin: 'ada',
      }),
    };
  }

  /** The same pull requests, as a guest connection read them after a push. */
  static guestAfterPush(): ConnectionRecords {
    const owned = Reads.owned();
    return {
      ...owned,
      connectionId: guestId,
      kind: 'guest',
      records: {
        ...owned.records,
        pullRequests: owned.records.pullRequests.map((pullRequest) => ({
          ...pullRequest,
          headSha: 'guest-head',
        })),
      },
    };
  }
}

class Snoozes {
  static of(headSha: string) {
    return [{ pullRequestId: 'PR_1', headSha, until }];
  }
}

describe('SnoozedReviewRequests, as the feed assembles them', () => {
  it('marks a review request whose head is the one that was snoozed', () => {
    const feed = GithubFeedAssembly.assemble([Reads.owned()], {
      readerUserId: adaId,
      readerLogin: 'ada',
      snoozes: Snoozes.of('sha1'),
    });

    expect(feed.reviewRequests.map(({ snoozedUntil }) => snoozedUntil)).toEqual(
      [until.toISOString()],
    );
  });

  it('leaves a review request unmarked without a snooze, and after a new push', () => {
    const plain = GithubFeedAssembly.assemble([Reads.owned()], {
      readerUserId: adaId,
      readerLogin: 'ada',
    });
    const pushed = GithubFeedAssembly.assemble([Reads.owned()], {
      readerUserId: adaId,
      readerLogin: 'ada',
      snoozes: Snoozes.of('older'),
    });

    expect(plain.reviewRequests[0]?.snoozedUntil).toBeNull();
    expect(pushed.reviewRequests[0]?.snoozedUntil).toBeNull();
  });

  it('compares against the copy that merging two connections keeps', () => {
    const connections = [Reads.guestAfterPush(), Reads.owned()];

    const shownCopy = GithubFeedAssembly.assemble(connections, {
      readerUserId: adaId,
      readerLogin: 'ada',
      snoozes: Snoozes.of('guest-head'),
    });
    const otherCopy = GithubFeedAssembly.assemble(connections, {
      readerUserId: adaId,
      readerLogin: 'ada',
      snoozes: Snoozes.of('sha1'),
    });

    expect(shownCopy.reviewRequests).toHaveLength(1);
    expect(shownCopy.reviewRequests[0]?.snoozedUntil).toBe(until.toISOString());
    expect(otherCopy.reviewRequests[0]?.snoozedUntil).toBeNull();
  });

  it('adds the field to review requests only', () => {
    const feed = GithubFeedAssembly.assemble([Reads.owned()], {
      readerUserId: adaId,
      readerLogin: 'ada',
      snoozes: Snoozes.of('sha1'),
    });

    expect(feed.reviewRequests[0]).toHaveProperty('snoozedUntil');
    expect(feed.myPullRequests[0]).not.toHaveProperty('snoozedUntil');
    for (const merge of feed.recentMerges) {
      expect(merge).not.toHaveProperty('snoozedUntil');
    }
  });
});

describe('SnoozedReviewRequests.moved', () => {
  const requests = GithubFeedAssembly.assemble([Reads.owned()], {
    readerUserId: adaId,
    readerLogin: 'ada',
  }).reviewRequests;

  it('names the snoozes of a request the feed shows at another head', () => {
    expect(
      SnoozedReviewRequests.moved({ requests, snoozes: Snoozes.of('older') }),
    ).toEqual([{ pullRequestId: 'PR_1', headSha: 'older' }]);
  });

  it('leaves a snooze at the shown head, and one for a request the feed does not show', () => {
    const absent = [{ pullRequestId: 'PR_404', headSha: 'x', until }];

    expect(
      SnoozedReviewRequests.moved({
        requests,
        snoozes: [...Snoozes.of('sha1'), ...absent],
      }),
    ).toEqual([]);
  });
});
