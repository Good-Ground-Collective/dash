import type { ActivityPullRequest } from '@dash/integrations-core';

import {
  GithubFeedFixtures,
  graceId,
  guestId,
} from '#src/github-feed/__tests__/support/github-feed-fixtures.ts';
import type { ConnectionRecords } from '#src/github-feed/repositories/github-records/github-record-reader.ts';
import { ActivityRecords } from '#src/github-feed/services/activity-records/activity-records.ts';
import { AssembledConnections } from '#src/github-feed/services/github-feed-assembly/__tests__/support/assembled-connections.ts';

/** Ada's connection, read with her token, holding work of hers and of Grace's. */
export class SharedConnection {
  static read(overrides: Partial<ConnectionRecords> = {}): ConnectionRecords {
    const activity = GithubFeedFixtures.activity();
    const [issue] = activity.assignedIssues;
    const teamOnly = [{ kind: 'team' as const, name: 'platform' }];
    return AssembledConnections.read({
      records: ActivityRecords.from({
        activity: {
          ...activity,
          reviewRequests: [
            SharedConnection.pull(1, {
              author: 'linus',
              requestedReviewers: teamOnly,
            }),
          ],
          authoredPullRequests: [
            SharedConnection.pull(2, {
              author: 'ada',
              requestedReviewers: [{ kind: 'user', name: 'Grace' }],
            }),
            SharedConnection.pull(7, { author: 'grace' }),
            SharedConnection.pull(8, { author: null }),
          ],
          mergedPullRequests: [
            SharedConnection.merged(3, 'ada'),
            SharedConnection.merged(4, 'grace'),
            SharedConnection.merged(9, null),
          ],
          assignedIssues:
            issue === undefined
              ? []
              : [
                  { ...issue, assignees: ['ada'] },
                  { ...issue, externalId: 'I_6', assignees: ['grace'] },
                ],
        },
        viewerLogin: overrides.viewerLogin ?? 'ada',
      }),
      ...overrides,
    });
  }

  /** The same work read through a guest token Grace added, which posts as Ada or as `viewerLogin`. */
  static gracesGuest(
    overrides: Partial<ConnectionRecords> = {},
  ): ConnectionRecords {
    return SharedConnection.read({
      connectionId: guestId,
      kind: 'guest',
      connectedBy: graceId,
      ...overrides,
    });
  }

  private static pull(
    number: number,
    overrides: Partial<ActivityPullRequest>,
  ): ActivityPullRequest {
    return GithubFeedFixtures.pullRequest({
      number,
      requestedReviewers: [],
      ...overrides,
    });
  }

  private static merged(
    number: number,
    author: string | null,
  ): ActivityPullRequest {
    return SharedConnection.pull(number, {
      author,
      state: 'merged',
      mergedAt: '2026-11-26T09:00:00Z',
    });
  }
}
