import { z } from 'zod';

import type { GithubRecordReader } from '#src/github-feed/repositories/github-records/github-record-reader.ts';
import { GithubFeedAssembly } from '#src/github-feed/services/github-feed-assembly/github-feed-assembly.ts';

const recordedGithubWorkCountsPropsSchema = z.object({
  reader: z.custom<Pick<GithubRecordReader, 'recordsFor'>>(),
});

/** How much GitHub work of kinds Needs you once raised, and no longer does, was read. */
export interface GithubWorkCounts {
  /** The pull requests that asked the person for a review, and the person's own open pull requests with a failing check, that were updated since `since`, as the last reads of the workspace's connections left them. */
  since(props: { userId: string; workspaceId: string; since: Date }): Promise<{
    reviewRequests: number;
    failingOwnPullRequests: number;
  }>;
}

export class RecordedGithubWorkCounts implements GithubWorkCounts {
  private readonly reader: Pick<GithubRecordReader, 'recordsFor'>;

  constructor(props: z.input<typeof recordedGithubWorkCountsPropsSchema>) {
    this.reader = recordedGithubWorkCountsPropsSchema.parse(props).reader;
  }

  async since(props: {
    userId: string;
    workspaceId: string;
    since: Date;
  }): Promise<{
    reviewRequests: number;
    failingOwnPullRequests: number;
  }> {
    const feed = GithubFeedAssembly.assemble(
      await this.reader.recordsFor({ workspaceId: props.workspaceId }),
      { readerUserId: props.userId },
    );
    const recent = ({ updatedAt }: { updatedAt: string }): boolean =>
      new Date(updatedAt).getTime() >= props.since.getTime();

    return {
      reviewRequests: feed.reviewRequests.filter(recent).length,
      failingOwnPullRequests: feed.myPullRequests.filter(
        (pullRequest) =>
          recent(pullRequest) &&
          (pullRequest.failingChecks.length > 0 ||
            (pullRequest.checks?.failure ?? 0) > 0),
      ).length,
    };
  }
}
