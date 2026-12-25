import { describe, expect, it } from 'vitest';

import { LinkedGithubAccounts } from '#src/connections/__tests__/support/linked-github-accounts.ts';
import {
  adaId,
  graceId,
  GithubFeedFixtures,
  ownedId,
} from '#src/github-feed/__tests__/support/github-feed-fixtures.ts';
import type { ConnectionRecords } from '#src/github-feed/repositories/github-records/github-record-reader.ts';
import { ActivityRecords } from '#src/github-feed/services/activity-records/activity-records.ts';
import { RecordedGithubWorkCounts } from '#src/github-feed/services/github-work-counts/github-work-counts.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const connection: ConnectionRecords = {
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

const linkedAccounts = LinkedGithubAccounts.of({ [adaId]: 'ada' });

const counts = new RecordedGithubWorkCounts({
  linkedAccounts,
  reader: {
    recordsFor: async ({ workspaceId }) =>
      workspaceId === foundingWorkspaceId ? [connection] : [],
  },
});

describe('RecordedGithubWorkCounts', () => {
  it('counts the review requests and the own pull requests with a failing check updated in the window', async () => {
    expect(
      await counts.since({
        userId: adaId,
        workspaceId: foundingWorkspaceId,
        since: new Date('2026-11-19T12:00:00.000Z'),
      }),
    ).toEqual({ reviewRequests: 1, failingOwnPullRequests: 1 });
  });

  it('leaves out what was last updated before the window', async () => {
    expect(
      await counts.since({
        userId: adaId,
        workspaceId: foundingWorkspaceId,
        since: new Date('2026-11-26T10:30:00.000Z'),
      }),
    ).toEqual({ reviewRequests: 0, failingOwnPullRequests: 1 });
    expect(
      await counts.since({
        userId: adaId,
        workspaceId: foundingWorkspaceId,
        since: new Date('2026-11-26T11:30:00.000Z'),
      }),
    ).toEqual({ reviewRequests: 0, failingOwnPullRequests: 0 });
  });

  it('counts nothing for a workspace that holds no connection', async () => {
    expect(
      await counts.since({
        userId: adaId,
        workspaceId: '00000000-0000-4000-8000-0000000000b0',
        since: new Date('2026-11-19T12:00:00.000Z'),
      }),
    ).toEqual({ reviewRequests: 0, failingOwnPullRequests: 0 });
  });

  it('counts an item once when a colleague’s connection also saw it', async () => {
    const shared = new RecordedGithubWorkCounts({
      linkedAccounts,
      reader: {
        recordsFor: async () => [
          connection,
          {
            ...connection,
            connectionId: 'colleagues',
            connectedBy: '00000000-0000-4000-8000-00000000000b',
          },
        ],
      },
    });

    expect(
      await shared.since({
        userId: adaId,
        workspaceId: foundingWorkspaceId,
        since: new Date('2026-11-19T12:00:00.000Z'),
      }),
    ).toEqual({ reviewRequests: 1, failingOwnPullRequests: 1 });
  });
});

describe('RecordedGithubWorkCounts for another reader of a shared connection', () => {
  it.each([
    ['a member linked as somebody else', { [graceId]: 'hopper' }],
    ['a member with no linked account', {}],
  ])('counts none of its owner’s work for %s', async (_reader, logins) => {
    const shared = new RecordedGithubWorkCounts({
      reader: { recordsFor: async () => [connection] },
      linkedAccounts: LinkedGithubAccounts.of(logins),
    });

    expect(
      await shared.since({
        userId: graceId,
        workspaceId: foundingWorkspaceId,
        since: new Date('2026-11-19T12:00:00.000Z'),
      }),
    ).toEqual({ reviewRequests: 0, failingOwnPullRequests: 0 });
  });

  it('counts the work of the token on a guest connection the person added, with no linked account', async () => {
    const guests = new RecordedGithubWorkCounts({
      reader: {
        recordsFor: async () => [
          { ...connection, kind: 'guest', connectedBy: graceId },
        ],
      },
      linkedAccounts: LinkedGithubAccounts.of({}),
    });

    expect(
      await guests.since({
        userId: graceId,
        workspaceId: foundingWorkspaceId,
        since: new Date('2026-11-19T12:00:00.000Z'),
      }),
    ).toEqual({ reviewRequests: 1, failingOwnPullRequests: 1 });
  });
});
