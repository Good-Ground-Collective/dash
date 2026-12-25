import {
  GithubFeedFixtures,
  graceId,
  guestId,
} from '#src/github-feed/__tests__/support/github-feed-fixtures.ts';
import type { ConnectionRecords } from '#src/github-feed/repositories/github-records/github-record-reader.ts';
import { ActivityRecords } from '#src/github-feed/services/activity-records/activity-records.ts';
import { AssembledConnections } from '#src/github-feed/services/github-feed-assembly/__tests__/support/assembled-connections.ts';

/** Sorts before the reader's own connection id. */
export const colleaguesId = '00000000-0000-4000-8000-000000000001';

/** Two guest connections to one organization: Ada's, and a colleague's whose copy of every item is told apart by its wording. */
export class TwoPeopleConnections {
  static readers(): ConnectionRecords {
    return AssembledConnections.read({
      connectionId: guestId,
      kind: 'guest',
      lastSyncedAt: '2026-11-26T11:00:00.000Z',
      records: TwoPeopleConnections.records(),
    });
  }

  /** Synced later than Ada's. */
  static colleagues(): ConnectionRecords {
    const records = TwoPeopleConnections.records();
    const theirs = (text: string) => `${text} theirs`;
    return AssembledConnections.read({
      connectionId: colleaguesId,
      kind: 'guest',
      connectedBy: graceId,
      viewerLogin: 'grace',
      records: {
        ...records,
        pullRequests: records.pullRequests.map((pull) => ({
          ...pull,
          title: theirs(pull.title),
        })),
        releases: records.releases.map((release) => ({
          ...release,
          tagName: theirs(release.tagName),
        })),
        workflowRuns: records.workflowRuns.map((run) => ({
          ...run,
          workflowName: theirs(run.workflowName),
        })),
        issues: records.issues.map((issue) => ({
          ...issue,
          title: theirs(issue.title),
        })),
        repositories: records.repositories.map((repository) => ({
          ...repository,
          defaultBranchHeadSha: 'their-head',
        })),
      },
    });
  }

  private static records() {
    return ActivityRecords.from({
      activity: {
        ...GithubFeedFixtures.activity(),
        releases: [
          GithubFeedFixtures.release({
            id: 'v1',
            publishedAt: '2026-11-25T10:00:00Z',
          }),
        ],
      },
      viewerLogin: 'ada',
    });
  }
}
