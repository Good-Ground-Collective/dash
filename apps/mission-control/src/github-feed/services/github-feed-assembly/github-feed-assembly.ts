import type {
  GithubFeed,
  GithubFeedDefaultBranch,
} from '#src/github-feed/contracts/github-feed.ts';
import type { ReviewSnooze } from '#src/github-feed/contracts/review-snooze.ts';
import type { ConnectionRecords } from '#src/github-feed/repositories/github-records/github-record-reader.ts';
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
 * whatever its kind, and filters by the login each connection was read for. An item two
 * connections both see appears once and names every connection that saw it, so filtering by
 * either connection finds it. The policy says which default-branch checks count; with
 * none given, nothing is watched. Snoozes mark the review requests they cover. Each connection's review bots choose its bot verdicts; a connection with none listed has none.
 */
export class GithubFeedAssembly {
  static assemble(
    connections: readonly ConnectionRecords[],
    options: {
      policy?: WatchedCheckPolicy;
      snoozes?: readonly ReviewSnooze[];
      reviewBots?: ReadonlyMap<string, readonly string[]>;
    } = {},
  ): GithubFeed {
    const {
      policy = new WatchedCheckPolicy(),
      snoozes = [],
      reviewBots = new Map(),
    } = options;
    const groups = connections.map((connection) =>
      GithubFeedAssembly.groupsOf({ connection, policy, reviewBots }),
    );
    return {
      connections: connections.map((connection) =>
        GithubFeedAssembly.summary(connection),
      ),
      reviewRequests: SnoozedReviewRequests.of({
        requests: GithubFeedAssembly.newest({
          items: groups.flatMap((group) => group.reviewRequests),
          timeOf: ({ updatedAt }) => updatedAt,
        }),
        snoozes,
      }),
      myPullRequests: GithubFeedAssembly.newest({
        items: groups.flatMap((group) => group.myPullRequests),
        timeOf: ({ updatedAt }) => updatedAt,
      }),
      recentMerges: GithubFeedAssembly.newest({
        items: groups.flatMap((group) => group.recentMerges),
        timeOf: ({ mergedAt }) => mergedAt ?? '',
      }),
      releases: GithubFeedAssembly.newest({
        items: groups.flatMap((group) => group.releases),
        timeOf: ({ publishedAt }) => publishedAt,
      }),
      failedRuns: GithubFeedAssembly.newest({
        items: groups.flatMap((group) => group.failedRuns),
        timeOf: ({ updatedAt }) => updatedAt,
      }),
      defaultBranches: GithubFeedAssembly.byRepository(
        groups.flatMap((group) =>
          group.defaultBranches.map((branch) => ({
            branch,
            syncedAt: group.lastSyncedAt,
          })),
        ),
      ),
      unreadableRepositories: UnreadableRepositories.merge(
        groups.map((group) => group.reach),
      ),
      assignedIssues: GithubFeedAssembly.newest({
        items: groups.flatMap((group) => group.assignedIssues),
        timeOf: ({ updatedAt }) => updatedAt,
      }),
    };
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
    policy: WatchedCheckPolicy;
    reviewBots: ReadonlyMap<string, readonly string[]>;
  }) {
    const { connection } = props;
    const { records, viewerLogin } = connection;
    const me = viewerLogin?.toLowerCase() ?? null;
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

  /** A repository two connections both read appears once, with the checks of the connection that synced most recently, whatever the order they come in, and the ids of every connection that read it. A connection never synced counts as oldest. */
  private static byRepository(
    reads: readonly {
      branch: GithubFeedDefaultBranch;
      syncedAt: string | null;
    }[],
  ): GithubFeedDefaultBranch[] {
    const unique = new Map<
      string,
      {
        branch: GithubFeedDefaultBranch;
        syncedAt: string;
        connectionIds: Set<string>;
      }
    >();
    for (const { branch, syncedAt } of reads) {
      const stamp = syncedAt ?? '';
      const kept = unique.get(branch.repository.fullName);
      const connectionIds = new Set([
        ...(kept?.connectionIds ?? []),
        ...branch.connectionIds,
      ]);
      if (kept === undefined || stamp > kept.syncedAt) {
        unique.set(branch.repository.fullName, {
          branch,
          syncedAt: stamp,
          connectionIds,
        });
      } else {
        kept.connectionIds = connectionIds;
      }
    }
    return [...unique.values()]
      .map(({ branch, connectionIds }) => ({
        ...branch,
        connectionIds: [...connectionIds].toSorted(),
      }))
      .toSorted((left, right) =>
        left.repository.fullName.localeCompare(right.repository.fullName),
      );
  }

  /** One copy of each item, from the first connection that saw it, naming every connection that did. Newest first. */
  private static newest<T extends Item>(props: {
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
        connectionId: connectionIds[0] ?? kept.connectionId,
        connectionIds,
      });
    }
    return [...unique.values()].toSorted((left, right) =>
      props.timeOf(right).localeCompare(props.timeOf(left)),
    );
  }
}
