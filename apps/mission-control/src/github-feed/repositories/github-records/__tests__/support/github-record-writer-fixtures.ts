import {
  fixedNow,
  GithubFeedFixtures,
  ownedId,
} from '#src/github-feed/__tests__/support/github-feed-fixtures.ts';
import type { GithubRecordsDatabase } from '#src/github-feed/__tests__/support/github-records-database.ts';
import type { GithubReleaseRead } from '#src/github-feed/contracts/github-records.ts';
import { ActivityRecords } from '#src/github-feed/services/activity-records/activity-records.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

export const mergedAt = '2026-11-26T09:00:00Z';
export const merged = ActivityRecords.from({
  activity: {
    ...GithubFeedFixtures.activity(),
    mergedPullRequests: [
      GithubFeedFixtures.mergedPullRequest({ number: 3, mergedAt }),
    ],
    releases: [GithubFeedFixtures.release({ id: 'v1', publishedAt: mergedAt })],
  },
  viewerLogin: 'ada',
});
const withTwoRepositories = {
  ...merged,
  releases: [
    ...merged.releases,
    ...merged.releases.map((release) => ({
      ...release,
      nodeId: 'REL_other',
      repositoryNodeId: 'R_other',
    })),
  ],
};

export const later = new Date(fixedNow.getTime() + 15 * 60_000);

/** Stores records through the writer under test, then reads back what survived. */
export class GithubRecordWriterFixtures {
  static async owned(database: GithubRecordsDatabase) {
    const [owned] = await database.reader.recordsFor({
      workspaceId: foundingWorkspaceId,
    });
    return owned;
  }

  static async afterRead(props: {
    database: GithubRecordsDatabase;
    releaseReads: GithubReleaseRead[];
    createdAt: string | null;
    returned: typeof merged.releases;
  }) {
    const { writer } = props.database;
    const read = {
      workspaceId: foundingWorkspaceId,
      connectionId: ownedId,
      viewerLogin: 'ada',
      truncated: false,
    };

    await writer.replace({
      ...read,
      records: {
        ...withTwoRepositories,
        releases: withTwoRepositories.releases.map((release) => ({
          ...release,
          createdAt: props.createdAt,
        })),
      },
      releaseReads: [],
      syncedAt: fixedNow,
    });

    await writer.replace({
      ...read,
      records: { ...merged, releases: props.returned },
      releaseReads: props.releaseReads,
      syncedAt: later,
    });

    return (await GithubRecordWriterFixtures.owned(props.database))?.records;
  }
}
