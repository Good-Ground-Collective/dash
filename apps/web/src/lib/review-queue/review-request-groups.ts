import type { GithubFeedPullRequest } from '#lib/api/github-feed-contracts.ts';
import type { FeedBadge } from '#lib/github-feed/feed-rows.ts';

/** The review queue groups, in the order the tab shows them. */
export const reviewGroupKeys = [
  'needsHuman',
  'botApproved',
  'waitingOnAuthor',
] as const;

export type ReviewGroupKey = (typeof reviewGroupKeys)[number];

/** The title of each review group and what its card says when empty. */
export const reviewGroupCopy = {
  needsHuman: {
    title: 'Needs a human',
    empty: 'No review requests need a human.',
  },
  botApproved: {
    title: 'Bot approved / skim',
    empty: 'No review requests are bot approved.',
  },
  waitingOnAuthor: {
    title: 'Waiting on author',
    empty: 'No review requests are waiting on their author.',
  },
} satisfies Record<ReviewGroupKey, { title: string; empty: string }>;

/** Where a review request sits and, on Needs a human, why. */
export interface ReviewRequestPlacement {
  group: ReviewGroupKey;
  reason: string | null;
}

export interface ReviewGroupSplit<T extends GithubFeedPullRequest> {
  needsHuman: T[];
  botApproved: T[];
  waitingOnAuthor: T[];
}

const sizeLimits = [
  ['XS', 10],
  ['S', 100],
  ['M', 400],
  ['L', 1000],
] as const;

/**
 * Sorts review requests by what the reader must do next, from the review bot's
 * verdict on the current head, the draft flag and the checks. The review
 * decision is never read: guest connections do not have it.
 */
export class ReviewRequestGroups {
  /** The first rule a review request meets: draft, bot changes requested, failing checks, a missing or outdated bot review, a comment-only review, then an approval. */
  static placementOf(pull: GithubFeedPullRequest): ReviewRequestPlacement {
    const bot = pull.botReview;
    if (pull.draft) return { group: 'waitingOnAuthor', reason: null };
    if (bot?.state === 'changes_requested' && bot.current) {
      return { group: 'waitingOnAuthor', reason: null };
    }
    if (pull.checks?.state === 'failure' || (pull.checks?.failure ?? 0) > 0) {
      return { group: 'needsHuman', reason: 'Checks failing' };
    }
    if (bot === null) {
      return { group: 'needsHuman', reason: 'No bot review yet' };
    }
    if (!bot.current) {
      return { group: 'needsHuman', reason: 'Bot review is for an older push' };
    }
    if (bot.state === 'commented') {
      return { group: 'needsHuman', reason: 'Bot left comments, no verdict' };
    }
    return { group: 'botApproved', reason: null };
  }

  /** Every group, each keeping the order given. */
  static split<T extends GithubFeedPullRequest>(
    pulls: readonly T[],
  ): ReviewGroupSplit<T> {
    const only = (key: ReviewGroupKey): T[] =>
      pulls.filter(
        (pull) => ReviewRequestGroups.placementOf(pull).group === key,
      );
    return {
      needsHuman: only('needsHuman'),
      botApproved: only('botApproved'),
      waitingOnAuthor: only('waitingOnAuthor'),
    };
  }

  /** The bot's verdict as a chip, or `null` when it has left no review. */
  static botChip(pull: GithubFeedPullRequest): FeedBadge | null {
    const bot = pull.botReview;
    if (bot === null) return null;
    if (!bot.current) return { label: 'Bot review outdated', tone: 'warn' };
    if (bot.state === 'approved') return { label: 'Bot approved', tone: 'ok' };
    if (bot.state === 'changes_requested') {
      return { label: 'Bot asked for changes', tone: 'bad' };
    }
    return { label: 'Bot commented', tone: 'neutral' };
  }

  /** The size as a chip such as “S · 4 files”, or `null` when GitHub reported none. */
  static sizeChip(pull: GithubFeedPullRequest): FeedBadge | null {
    const size = pull.size;
    if (size === null) return null;
    const lines = size.additions + size.deletions;
    const bucket = sizeLimits.find(([, limit]) => lines <= limit)?.[0] ?? 'XL';
    const noun = size.changedFiles === 1 ? 'file' : 'files';
    return {
      label: `${bucket} · ${size.changedFiles} ${noun}`,
      tone: 'neutral',
    };
  }
}
