import type { PullDiffReader } from '#src/github-feed/services/pull-diff-reader/pull-diff-reader.ts';

/** Hears which open pull requests a person has been asked to review, as each read of a connection finds them. */
export interface ReviewRequestWatch {
  /** False while nothing is listening, so the feed need not look up review requests to tell it. Absent means listening. */
  readonly listening?: boolean;
  /** Called from a workflow body once a read of the connection has stored its pull requests. `workspaceId` is the connection's workspace. `pullRequestNodeIds` are the open ones the connection's owner is asked to review, directly or through a team, and may include ones seen before. */
  seen(props: {
    userId: string;
    connectionId: string;
    workspaceId: string;
    pullRequestNodeIds: readonly string[];
  }): Promise<void>;
}

/** Hears nothing: the feed behaves as if no one were watching. */
export class IgnoringReviewRequestWatch implements ReviewRequestWatch {
  readonly listening = false;

  async seen(): Promise<void> {
    return undefined;
  }
}

/** What another module needs from the GitHub feed to work on the pull requests a person is asked to review. */
export interface ReviewRequestFeed {
  /** Reads a pull request's diff through the connection that reaches it. */
  readonly pullDiffs: PullDiffReader;
  /** Starts telling `watch` about each connection's review requests as reads store them. */
  watchReviewRequests(watch: ReviewRequestWatch): void;
}
