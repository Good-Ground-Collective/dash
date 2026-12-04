import { describe, expect, it } from 'vitest';

import {
  GithubFeedFixtures,
  ownedId,
} from '#src/github-feed/__tests__/support/github-feed-fixtures.ts';
import type { ConnectionRecords } from '#src/github-feed/repositories/github-records/github-record-reader.ts';
import { ActivityRecords } from '#src/github-feed/services/activity-records/activity-records.ts';
import { RecordedGithubWorkCounts } from '#src/github-feed/services/github-work-counts/github-work-counts.ts';

const connection: ConnectionRecords = {
  connectionId: ownedId,
  kind: 'owned',
  accountLogin: 'acme',
  accountKind: 'organization',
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

const counts = new RecordedGithubWorkCounts({
  reader: { recordsFor: async () => [connection] },
});

describe('RecordedGithubWorkCounts', () => {
  it('counts the review requests and the own pull requests with a failing check updated in the window', async () => {
    expect(
      await counts.since({
        userId: 'ada',
        since: new Date('2026-11-19T12:00:00.000Z'),
      }),
    ).toEqual({ reviewRequests: 1, failingOwnPullRequests: 1 });
  });

  it('leaves out what was last updated before the window', async () => {
    expect(
      await counts.since({
        userId: 'ada',
        since: new Date('2026-11-26T10:30:00.000Z'),
      }),
    ).toEqual({ reviewRequests: 0, failingOwnPullRequests: 1 });
    expect(
      await counts.since({
        userId: 'ada',
        since: new Date('2026-11-26T11:30:00.000Z'),
      }),
    ).toEqual({ reviewRequests: 0, failingOwnPullRequests: 0 });
  });
});
