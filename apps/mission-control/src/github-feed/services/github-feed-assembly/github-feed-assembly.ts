import type { GithubFeed } from '#src/github-feed/contracts/github-feed.ts';
import type { ReviewSnooze } from '#src/github-feed/contracts/review-snooze.ts';
import type { ConnectionRecords } from '#src/github-feed/repositories/github-records/github-record-reader.ts';
import {
  type DefaultBranchRead,
  DefaultBranchReads,
} from '#src/github-feed/services/github-feed-assembly/default-branch-reads.ts';
import { FeedView } from '#src/github-feed/services/github-feed-assembly/feed-view.ts';
import { ReaderLogins } from '#src/github-feed/services/github-feed-assembly/reader-logins.ts';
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
 * whatever its kind and whoever made it. The reader's GitHub logins, compared without
 * regard to case, pick their review requests, pull requests, merges and assigned issues.
 * Their linked login counts on every connection. On a guest connection they added
 * themselves, the login its token was read with counts too, for that connection's records
 * only, linked account or not. A reader with neither has none. A review is requested of them
 * when the request names them, or when the read by their login found it, which is how a
 * request through a team is known. An item two connections both see appears once, as the
 * reader's own connection saw it when one did, and names every connection that saw it, so
 * filtering by either connection finds it. The policy says which default-branch checks count; with none given, nothing is
 * watched. Snoozes mark the review requests they cover. Each connection's review bots choose
 * its bot verdicts; a connection with none listed has none.
 */
export class GithubFeedAssembly {
  static assemble(
    connections: readonly ConnectionRecords[],
    options: {
      readerUserId: string;
      readerLogin: string | null;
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
      readerLogin,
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
        readerLogin,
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
    readerLogin: string | null;
    policy: WatchedCheckPolicy;
    reviewBots: ReadonlyMap<string, readonly string[]>;
  }) {
    const { connection } = props;
    const { records } = connection;
    const isMe = ReaderLogins.matcherFor(props);
    const { requested, assigned } = GithubFeedAssembly.subjectsOf({
      records,
      isMe,
    });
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
        .filter((pullRequest) => isMe(pullRequest.author))
        .map((pullRequest) => view.myPullRequest(pullRequest)),
      recentMerges: records.pullRequests
        .filter(
          (pullRequest) =>
            pullRequest.state === 'merged' &&
            pullRequest.mergedAt !== null &&
            isMe(pullRequest.author),
        )
        .map((pullRequest) => view.pullRequest(pullRequest)),
      releases: records.releases.map((release) => view.release(release)),
      failedRuns: records.workflowRuns.map((run) => view.run(run)),
      defaultBranches: view.defaultBranches(),
      reach: GithubFeedAssembly.reachOf(view),
      assignedIssues: records.issues
        .filter((issue) => assigned.has(issue.nodeId))
        .map((issue) => view.issue(issue)),
    };
  }

  /** The node ids of the pull requests asking the reader for a review, and of the issues assigned to them. */
  private static subjectsOf(props: {
    records: ConnectionRecords['records'];
    isMe: (login: string | null) => boolean;
  }) {
    const { records, isMe } = props;
    const inRole = (role: 'review_requested' | 'assignee') =>
      records.assignments
        .filter(
          (assignment) => assignment.role === role && isMe(assignment.login),
        )
        .map((assignment) => assignment.subjectNodeId);
    const named = records.reviewRequests
      .filter(
        (request) => request.reviewerKind === 'user' && isMe(request.reviewer),
      )
      .map((request) => request.pullRequestNodeId);

    return {
      requested: new Set([...inRole('review_requested'), ...named]),
      assigned: new Set(inRole('assignee')),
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

  /**
   * One copy of each item, from the first connection that saw it, naming every connection
   * that did, and one of the reader's own as `connectionId` when one saw it. Newest first,
   * then by id.
   */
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
    return [...unique.values()].toSorted(
      (left, right) =>
        props.timeOf(right).localeCompare(props.timeOf(left)) ||
        left.id.localeCompare(right.id),
    );
  }
}
