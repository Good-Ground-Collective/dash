import type {
  GithubFeedIssue,
  GithubFeedMyPullRequest,
  GithubFeedPullRequest,
  GithubFeedRelease,
} from '#lib/api/github-feed-contracts.ts';
import { FailingChecks } from '#lib/github-feed/failing-checks.ts';
import type { FailingCheckSet } from '#lib/github-feed/ci-types.ts';
import {
  type ReviewGroupKey,
  type ReviewRequestPlacement,
  type SnoozablePullRequest,
  ReviewRequestGroups,
} from '#lib/review-queue/review-request-groups.ts';

export type FeedBadgeTone = 'ok' | 'warn' | 'bad' | 'neutral';

/** `action` is set on a failing-checks pill that opens the failure in Dash. */
export interface FeedBadge {
  label: string;
  tone: FeedBadgeTone;
  action?: FailingCheckSet;
}

/** Who an item is by, as a row shows them: their name and, when GitHub has one, their photo. */
export interface FeedPerson {
  name: string;
  avatarUrl: string | null;
}

/** What the review queue needs of a request beyond how it looks: where it sits, which head the person saw, and whether it is snoozed. */
export interface ReviewQueueFacts {
  group: ReviewGroupKey;
  headSha: string;
  createdAt: Date;
  /** When the person sees the row wake, which a snooze they just made can move ahead of the feed. */
  snoozedUntil: Date | null;
  /** What the feed itself says, untouched by the person's own snoozes. */
  feedSnoozedUntil: Date | null;
  /** A bot account opened it, so once awake it returns to Dependency updates and not to its group. */
  fromBot: boolean;
}

/** One feed item as a row shows it. Every row opens the item on GitHub. */
export interface FeedRow {
  id: string;
  href: string;
  title: string;
  /** Where it lives, such as “acme/api #42”. */
  context: string;
  /** Such as “by grace”, or `null`. */
  detail: string | null;
  /** The author `detail` names, shown beside it with their photo. `null` when `detail` names nobody. */
  person: FeedPerson | null;
  updatedAt: Date;
  badges: FeedBadge[];
  /** Why a review request needs a human: `null` on a review row that needs no reason; rows outside the review tab leave it out. */
  reason?: string | null;
  /** Set on review queue rows only. */
  queue?: ReviewQueueFacts;
}

const reviewBadges = new Map<
  NonNullable<GithubFeedPullRequest['reviewDecision']>,
  FeedBadge
>([
  ['approved', { label: 'Approved', tone: 'ok' }],
  ['changes_requested', { label: 'Changes requested', tone: 'bad' }],
  ['review_required', { label: 'Review required', tone: 'warn' }],
]);

export class FeedRows {
  /** A pull request waiting on your review: who opened it, and whether it's a draft. */
  static reviewRequest(pull: GithubFeedPullRequest): FeedRow {
    return {
      ...FeedRows.pullBase(pull),
      ...FeedRows.byAuthor(pull),
      badges: pull.draft ? [{ label: 'Draft', tone: 'neutral' }] : [],
    };
  }

  /** A review request that also shows where its checks stand. */
  static reviewRequestWithChecks(pull: GithubFeedPullRequest): FeedRow {
    const row = FeedRows.reviewRequest(pull);
    const checks = FeedRows.pullChecks(pull);
    return checks === null ? row : { ...row, badges: [...row.badges, checks] };
  }

  /** A review request in the review queue: the checks chip, then the bot verdict and size chips, with the reason it was placed. */
  static reviewQueueRequest(
    pull: SnoozablePullRequest,
    placement: ReviewRequestPlacement,
  ): FeedRow {
    const row = FeedRows.reviewRequestWithChecks(pull);
    const extra = [
      ReviewRequestGroups.botChip(pull),
      ReviewRequestGroups.sizeChip(pull),
    ].filter((badge): badge is FeedBadge => badge !== null);
    return {
      ...row,
      badges: [...row.badges, ...extra],
      reason: placement.reason,
      queue: {
        group: placement.group,
        headSha: pull.headSha,
        createdAt: pull.createdAt,
        snoozedUntil: pull.snoozedUntil ?? null,
        feedSnoozedUntil: pull.snoozedUntil ?? null,
        fromBot: ReviewRequestGroups.isFromBot(pull),
      },
    };
  }

  /** Your own pull request: its review state, conflicts and checks. An open one's failing-checks pill opens the failure. */
  static myPullRequest(pull: GithubFeedMyPullRequest): FeedRow {
    const badges: FeedBadge[] = [];

    if (pull.draft) badges.push({ label: 'Draft', tone: 'neutral' });
    const review =
      pull.reviewDecision === null
        ? undefined
        : reviewBadges.get(pull.reviewDecision);
    if (review !== undefined) badges.push(review);
    if (pull.mergeable === 'conflicting') {
      badges.push({ label: 'Conflicts', tone: 'bad' });
    }
    const checks = FeedRows.pullChecks(pull);
    if (checks !== null) badges.push(checks);

    return {
      ...FeedRows.pullBase(pull),
      detail: null,
      person: null,
      badges,
    };
  }

  /** A pull request of yours that merged, timed by its merge. */
  static mergedPullRequest(pull: GithubFeedPullRequest): FeedRow {
    return {
      ...FeedRows.pullBase(pull),
      updatedAt: pull.mergedAt ?? pull.updatedAt,
      ...FeedRows.byAuthor(pull),
      badges: [{ label: 'Merged', tone: 'ok' }],
    };
  }

  /** A published release, linking to the release itself. */
  static release(release: GithubFeedRelease): FeedRow {
    return {
      id: release.id,
      href: release.url,
      title: release.name ?? release.tagName,
      context: `${release.repository.fullName} · ${release.tagName}`,
      ...FeedRows.byAuthor(release),
      updatedAt: release.publishedAt,
      badges: [
        { label: 'Shipped', tone: 'ok' },
        ...(release.prerelease
          ? [{ label: 'Pre-release', tone: 'neutral' } satisfies FeedBadge]
          : []),
      ],
    };
  }

  static assignedIssue(issue: GithubFeedIssue): FeedRow {
    return {
      id: issue.id,
      href: issue.url,
      title: issue.title,
      context: `${issue.repository.fullName} #${issue.number}`,
      ...FeedRows.byAuthor(issue),
      updatedAt: issue.updatedAt,
      badges: [],
    };
  }

  /** The checks pill of a pull request. When an open pull request's checks fail, the pill opens them in the check modal. */
  static pullChecks(
    pull: GithubFeedPullRequest | GithubFeedMyPullRequest,
  ): FeedBadge | null {
    const checks = FeedRows.checks(pull);
    const failing = pull.state === 'open' && pull.checks?.state === 'failure';
    if (checks === null || !failing) return checks;
    return { ...checks, action: FailingChecks.forPull(pull) };
  }

  /** “Checks pass”, “2 checks failing” or “Checks running”, “Checks unreadable” when GitHub refused to show them to the connection that read them, or `null` when the head has none. */
  static checks(
    pull: Pick<GithubFeedPullRequest, 'checks' | 'checksUnreadable'>,
  ): FeedBadge | null {
    if (pull.checksUnreadable) {
      return { label: 'Checks unreadable', tone: 'neutral' };
    }
    const { checks } = pull;
    if (checks === null) return null;
    if (checks.state === 'failure') {
      const count = Math.max(checks.failure, 1);
      return {
        label: `${count} ${count === 1 ? 'check' : 'checks'} failing`,
        tone: 'bad',
      };
    }
    if (checks.state === 'pending') {
      return { label: 'Checks running', tone: 'warn' };
    }
    return { label: 'Checks pass', tone: 'ok' };
  }

  private static pullBase(
    pull: GithubFeedPullRequest,
  ): Omit<FeedRow, 'detail' | 'person' | 'badges'> {
    return {
      id: pull.id,
      href: pull.url,
      title: pull.title,
      context: `${pull.repository.fullName} #${pull.number}`,
      updatedAt: pull.updatedAt,
    };
  }

  private static byAuthor(item: {
    author: string | null;
    authorAvatarUrl: string | null;
  }): Pick<FeedRow, 'detail' | 'person'> {
    if (item.author === null) return { detail: null, person: null };
    return {
      detail: `by ${item.author}`,
      person: { name: item.author, avatarUrl: item.authorAvatarUrl },
    };
  }
}
