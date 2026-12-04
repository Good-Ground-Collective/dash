import { z } from 'zod';
import { type FeedBadge, FeedRows } from '#lib/github-feed/feed-rows.ts';
import { RelativeTime } from '#lib/github-feed/relative-time.ts';
import { PullLinkedTickets } from '#lib/pull-view/pull-linked-tickets.ts';
import { PullConversation } from '#lib/pull-view/pull-conversation.ts';
import { PullReviewers } from '#lib/pull-view/pull-reviewers.ts';
import type {
  FoundPull,
  LinkedTicket,
  MentionedTickets,
  PullChecksSummary,
  PullConversationSummary,
  PullDescription,
  PullLiveState,
  PullPlacement,
  PullReviewer,
} from '#lib/pull-view/pull-view-types.ts';
import {
  reviewGroupCopy,
  ReviewRequestGroups,
} from '#lib/review-queue/review-request-groups.ts';

const viewPropsSchema = z.object({
  found: z.custom<FoundPull>(),
  now: z.date(),
  live: z.custom<PullLiveState>(),
  linkedTickets: z
    .array(z.custom<LinkedTicket>())
    .describe(
      'The issues the pull request closes, placed by the page loader, which alone holds the objectives.',
    ),
});

/** One pull request as its page words it: the stored facts from the feed, and the live conversation and reviewers when GitHub could be read. */
export class PullView {
  private readonly found: FoundPull;
  private readonly now: Date;
  private readonly live: PullLiveState;
  private readonly tickets: LinkedTicket[];

  constructor(props: z.input<typeof viewPropsSchema>) {
    const valid = viewPropsSchema.parse(props);
    this.found = valid.found;
    this.now = valid.now;
    this.live = valid.live;
    this.tickets = valid.linkedTickets;
  }

  /** The GitHub node id Mission Control's review routes take. */
  get id(): string {
    return this.found.pull.id;
  }

  /** Whether the pull request is still open, which is the only state Dash reviews. */
  get isOpen(): boolean {
    return this.found.source !== 'merged';
  }

  /** The head commit the stored feed last saw. */
  get headSha(): string {
    return this.found.pull.headSha;
  }

  /** Such as “acme-labs/api”. */
  get repositoryName(): string {
    return this.found.pull.repository.fullName;
  }

  /** The repository's page on GitHub, such as “https://github.com/acme-labs/api”. */
  get repositoryUrl(): string {
    return this.found.pull.repository.url;
  }

  get number(): number {
    return this.found.pull.number;
  }

  get title(): string {
    return this.found.pull.title;
  }

  /** Where it lives, such as “acme/api #42”. */
  get context(): string {
    const { pull } = this.found;
    return `${pull.repository.fullName} #${pull.number}`;
  }

  get author(): { name: string; avatarUrl: string | null } | null {
    const { pull } = this.found;
    if (pull.author === null) return null;
    return { name: pull.author, avatarUrl: pull.authorAvatarUrl };
  }

  get openedAt(): Date {
    return this.found.pull.createdAt;
  }

  /** Such as “5 days ago”. */
  get opened(): string {
    return RelativeTime.since(this.found.pull.createdAt, this.now);
  }

  /** The chips: draft, checks, bot verdict and size, with the review and conflict states on the person's own pull requests. None opens anything; the failing-checks button is in the Checks panel. */
  get badges(): FeedBadge[] {
    const { found } = this;
    if (found.source === 'review') {
      return FeedRows.reviewQueueRequest(
        found.pull,
        ReviewRequestGroups.placementOf(found.pull),
      ).badges.map(PullView.withoutAction);
    }
    const extras = PullView.botAndSizeChips(found.pull);
    if (found.source === 'mine') {
      return [...FeedRows.myPullRequest(found.pull).badges, ...extras].map(
        PullView.withoutAction,
      );
    }
    const checks = FeedRows.checks(found.pull);
    return [
      ...FeedRows.mergedPullRequest(found.pull).badges,
      ...(checks === null ? [] : [checks]),
      ...extras,
    ];
  }

  /** The review group a review request sits in. `null` for a pull request that is not waiting on the person's review. */
  get placement(): PullPlacement | null {
    const { found } = this;
    if (found.source !== 'review') return null;
    const { group, reason } = ReviewRequestGroups.placementOf(found.pull);
    return { group: reviewGroupCopy[group].title, reason };
  }

  get checks(): PullChecksSummary {
    const { pull } = this.found;
    const rollup = pull.checks;
    return {
      headline: pull.checksUnreadable
        ? "Checks can't be read with this token"
        : (FeedRows.checks(pull)?.label ?? 'No checks reported'),
      counts:
        rollup === null
          ? []
          : [
              { label: 'Passing', value: rollup.success },
              { label: 'Failing', value: rollup.failure },
              { label: 'Running', value: rollup.pending },
            ],
      failing: FeedRows.pullChecks(pull)?.action ?? null,
    };
  }

  /** Why the live read failed, for the notice that stands in for the conversation and reviewers. `null` when it loaded. */
  get liveFailure(): string | null {
    return this.live.status === 'failed' ? this.live.message : null;
  }

  /** What the author wrote in the pull request. `null` when the live read failed. */
  get description(): PullDescription | null {
    if (this.live.status === 'failed') return null;
    const { id, description } = this.live.details;
    return { pullId: id, bodyHtml: description.bodyHtml };
  }

  /** Issue comments and submitted reviews, oldest first. `null` when the live read failed. */
  get conversation(): PullConversationSummary | null {
    if (this.live.status === 'failed') return null;
    return new PullConversation({
      details: this.live.details,
      now: this.now,
    }).summary();
  }

  /** Who is asked to review and who has, with each reviewer's latest state. `null` when the live read failed. */
  get reviewers(): PullReviewer[] | null {
    if (this.live.status === 'failed') return null;
    return new PullReviewers({
      details: this.live.details,
      botVerdict: this.found.pull.botReview,
    }).list();
  }

  /** The issues the pull request closes, read live or from the stored feed, each with the epic and initiative that own it. */
  get linkedTickets(): LinkedTicket[] {
    return this.tickets;
  }

  /** The tickets the title and description name, linked through the connection's ticket link rules. */
  get mentionedTickets(): MentionedTickets {
    return PullLinkedTickets.mentionedIn(this.live);
  }

  get githubUrl(): string {
    return this.found.pull.url;
  }

  get checksUrl(): string {
    return `${this.found.pull.url}/checks`;
  }

  private static botAndSizeChips(pull: FoundPull['pull']): FeedBadge[] {
    return [
      ReviewRequestGroups.botChip(pull),
      ReviewRequestGroups.sizeChip(pull),
    ].filter((badge): badge is FeedBadge => badge !== null);
  }

  private static withoutAction(badge: FeedBadge): FeedBadge {
    return { label: badge.label, tone: badge.tone };
  }
}
