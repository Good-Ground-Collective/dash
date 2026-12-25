import type { GithubFeed } from '#src/github-feed/contracts/github-feed.ts';
import type { ReviewSnooze } from '#src/github-feed/contracts/review-snooze.ts';
import type { ConnectionRecords } from '#src/github-feed/repositories/github-records/github-record-reader.ts';
import {
  type DefaultBranchRead,
  DefaultBranchReads,
} from '#src/github-feed/services/github-feed-assembly/default-branch-reads.ts';
import { FeedView } from '#src/github-feed/services/github-feed-assembly/feed-view.ts';
import {
  type ConnectionReach,
  UnreadableRepositories,
} from '#src/github-feed/services/github-feed-assembly/unreadable-repositories.ts';
import { SnoozedReviewRequests } from '#src/github-feed/services/review-snoozes/snoozed-review-requests.ts';
import { WatchedCheckPolicy } from '#src/github-feed/services/watched-checks/watched-check-policy.ts';

interface Item {
  id: string;
  connectionId: string;
  connectionIds: string[];
}

/**
 * The feed's groups, built from stored rows. It reads every connection the same way,
 * whatever its kind, and filters by the login each connection was read for. That login stands
 * for the reader only on a connection the reader made, so another person's connection puts
 * nothing among their review requests, pull requests, merges or assigned issues. An item two
 * connections both see appears once, as the reader's own connection saw it when one did, and
 * names every connection that saw it, so filtering by either connection finds it. The policy says which default-branch checks count; with
 * none given, nothing is watched. Snoozes mark the review requests they cover. Each connection's review bots choose its bot verdicts; a connection with none listed has none.
 */
export class GithubFeedAssembly {
  static assemble(
    connections: readonly ConnectionRecords[],
    options: {
      readerUserId: string;
      policy?: WatchedCheckPolicy;
      snoozes?: readonly ReviewSnooze[];
      reviewBots?: ReadonlyMap<string, readonly string[]>;
    },
  ): GithubFeed {
    const snoozes = options.snoozes ?? [];
    const ownIds = GithubFeedAssembly.idsMadeBy(connections, options);
    const groups = GithubFeedAssembly.groupsFor(connections, options);
    return {
      connections: connections.map((connection) =>
        GithubFeedAssembly.summary(connection),
      ),
      reviewRequests: SnoozedReviewRequests.of({
        requests: GithubFeedAssembly.newest({
          ownIds,
          items: groups.flatMap((group) => group.reviewRequests),
          timeOf: ({ updatedAt }) => updatedAt,
        }),
        snoozes,
      }),
      myPullRequests: GithubFeedAssembly.newest({
        ownIds,
        items: groups.flatMap((group) => group.myPullRequests),
        timeOf: ({ updatedAt }) => updatedAt,
      }),
      recentMerges: GithubFeedAssembly.newest({
        ownIds,
        items: groups.flatMap((group) => group.recentMerges),
        timeOf: ({ mergedAt }) => mergedAt ?? '',
      }),
      releases: GithubFeedAssembly.newest({
        ownIds,
        items: groups.flatMap((group) => group.releases),
        timeOf: ({ publishedAt }) => publishedAt,
      }),
      failedRuns: GithubFeedAssembly.newest({
        ownIds,
        items: groups.flatMap((group) => group.failedRuns),
        timeOf: ({ updatedAt }) => updatedAt,
      }),
      defaultBranches: DefaultBranchReads.merge(
        GithubFeedAssembly.branchReadsOf(groups),
      ),
      unreadableRepositories: UnreadableRepositories.merge(
        groups.map((group) => group.reach),
      ),
      assignedIssues: GithubFeedAssembly.newest({
        ownIds,
        items: groups.flatMap((group) => group.assignedIssues),
        timeOf: ({ updatedAt }) => updatedAt,
      }),
    };
  }

  private static idsMadeBy(
    connections: readonly ConnectionRecords[],
    { readerUserId }: { readerUserId: string },
  ): ReadonlySet<string> {
    return new Set(
      connections
        .filter((connection) => connection.connectedBy === readerUserId)
        .map(({ connectionId }) => connectionId),
    );
  }

  private static branchReadsOf(
    groups: ReturnType<typeof GithubFeedAssembly.groupsFor>,
  ): DefaultBranchRead[] {
    return groups.flatMap((group) =>
      group.defaultBranches.map((branch) => ({
        branch,
        syncedAt: group.lastSyncedAt,
        own: group.own,
        inFull: group.reach.readInFull.has(branch.repository.fullName),
      })),
    );
  }

  private static groupsFor(
    connections: readonly ConnectionRecords[],
    options: Parameters<typeof GithubFeedAssembly.assemble>[1],
  ) {
    const {
      readerUserId,
      policy = new WatchedCheckPolicy(),
      reviewBots = new Map(),
    } = options;
    const ownFirst = connections.toSorted(
      (left, right) =>
        Number(right.connectedBy === readerUserId) -
        Number(left.connectedBy === readerUserId),
    );
    return ownFirst.map((connection) =>
      GithubFeedAssembly.groupsOf({
        connection,
        readerUserId,
        policy,
        reviewBots,
      }),
    );
  }

  private static summary(connection: ConnectionRecords) {
    return {
      id: connection.connectionId,
      accountLogin: connection.accountLogin,
      kind: connection.kind,
      accountKind: connection.accountKind,
      lastSyncedAt: connection.lastSyncedAt,
      lastError: connection.lastError,
      truncated: connection.truncated,
      defaultBranchNotice: connection.defaultBranchNotice,
    };
  }

  private static groupsOf(props: {
    connection: ConnectionRecords;
    readerUserId: string;
    policy: WatchedCheckPolicy;
    reviewBots: ReadonlyMap<string, readonly string[]>;
  }) {
    const { connection } = props;
    const { records, viewerLogin } = connection;
    const me =
      connection.connectedBy === props.readerUserId
        ? (viewerLogin?.toLowerCase() ?? null)
        : null;
    const assigned = (role: 'review_requested' | 'assignee') =>
      new Set(
        records.assignments
          .filter(
            (assignment) =>
              assignment.role === role && assignment.login.toLowerCase() === me,
          )
          .map((assignment) => assignment.subjectNodeId),
      );
    const requested = assigned('review_requested');
    const mine = assigned('assignee');
    const view = new FeedView({
      connection,
      policy: props.policy,
      reviewBots: props.reviewBots.get(connection.connectionId) ?? [],
    });

    const open = records.pullRequests.filter(
      (pullRequest) => pullRequest.state === 'open',
    );

    return {
      own: connection.connectedBy === props.readerUserId,
      lastSyncedAt: connection.lastSyncedAt,
      reviewRequests: open
        .filter((pullRequest) => requested.has(pullRequest.nodeId))
        .map((pullRequest) => view.pullRequest(pullRequest)),
      myPullRequests: open
        .filter((pullRequest) => pullRequest.author?.toLowerCase() === me)
        .map((pullRequest) => view.myPullRequest(pullRequest)),
      recentMerges: records.pullRequests
        .filter(
          (pullRequest) =>
            pullRequest.state === 'merged' &&
            pullRequest.mergedAt !== null &&
            pullRequest.author?.toLowerCase() === me,
        )
        .map((pullRequest) => view.pullRequest(pullRequest)),
      releases: records.releases.map((release) => view.release(release)),
      failedRuns: records.workflowRuns.map((run) => view.run(run)),
      defaultBranches: view.defaultBranches(),
      reach: GithubFeedAssembly.reachOf(view),
      assignedIssues: records.issues
        .filter((issue) => mine.has(issue.nodeId))
        .map((issue) => view.issue(issue)),
    };
  }

  private static reachOf(view: FeedView): ConnectionReach {
    const unreadable = view.unreadableRepositories();
    const unreadableNames = new Set(
      unreadable.map(({ repository }) => repository.fullName),
    );
    return {
      unreadable,
      readInFull: new Set(
        view
          .defaultBranches()
          .map(({ repository }) => repository.fullName)
          .filter((fullName) => !unreadableNames.has(fullName)),
      ),
    };
  }

  /** One copy of each item, from the first connection that saw it, naming every connection that did, and one of the reader's own as `connectionId` when one saw it. Newest first. */
  private static newest<T extends Item>(props: {
    ownIds: ReadonlySet<string>;
    items: readonly T[];
    timeOf: (item: T) => string;
  }): T[] {
    const unique = new Map<string, T>();
    for (const item of props.items) {
      const kept = unique.get(item.id);
      if (kept === undefined) {
        unique.set(item.id, item);
        continue;
      }
      const connectionIds = [
        ...new Set([...kept.connectionIds, ...item.connectionIds]),
      ].toSorted();
      unique.set(item.id, {
        ...kept,
        connectionId:
          connectionIds.find((id) => props.ownIds.has(id)) ??
          connectionIds[0] ??
          kept.connectionId,
        connectionIds,
      });
    }
    return [...unique.values()].toSorted((left, right) =>
      props.timeOf(right).localeCompare(props.timeOf(left)),
    );
  }
}
