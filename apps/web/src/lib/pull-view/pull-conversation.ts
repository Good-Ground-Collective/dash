import { z } from 'zod';
import type {
  PullDetails,
  PullReviewState,
} from '#lib/api/pull-details/pull-details-contracts.ts';
import { RelativeTime } from '#lib/github-feed/relative-time.ts';
import type {
  ConversationEntry,
  PullConversationSummary,
} from '#lib/pull-view/pull-view-types.ts';

/** How each review state reads, and the tone that marks it. */
export const reviewStateWords = {
  APPROVED: { label: 'Approved', tone: 'ok' },
  CHANGES_REQUESTED: { label: 'Changes requested', tone: 'warn' },
  COMMENTED: { label: 'Commented', tone: 'neutral' },
  DISMISSED: { label: 'Dismissed', tone: 'neutral' },
} as const satisfies Record<
  PullReviewState,
  { label: string; tone: ConversationEntry['tone'] }
>;

const conversationPropsSchema = z.object({
  details: z.custom<PullDetails>(),
  now: z.date(),
});

/** A pull request's issue comments and submitted reviews as one list, oldest first. */
export class PullConversation {
  private readonly details: PullDetails;
  private readonly now: Date;

  constructor(props: z.input<typeof conversationPropsSchema>) {
    const valid = conversationPropsSchema.parse(props);
    this.details = valid.details;
    this.now = valid.now;
  }

  summary(): PullConversationSummary {
    const entries = [...this.comments(), ...this.reviews()].sort(
      (a, b) => PullConversation.millis(a.at) - PullConversation.millis(b.at),
    );
    return { entries, truncated: this.details.truncated };
  }

  private comments(): ConversationEntry[] {
    return this.details.comments.map((comment) => ({
      kind: 'comment',
      key: `comment:${comment.url}`,
      author: {
        name: comment.author.login,
        avatarUrl: comment.author.avatarUrl,
      },
      stateLabel: null,
      tone: 'neutral',
      body: comment.body,
      at: comment.createdAt,
      when: RelativeTime.since(comment.createdAt, this.now),
      url: comment.url,
    }));
  }

  private reviews(): ConversationEntry[] {
    return this.details.reviews.map((review) => ({
      kind: 'review',
      key: `review:${review.url}`,
      author: {
        name: review.author.login,
        avatarUrl: review.author.avatarUrl,
      },
      stateLabel: reviewStateWords[review.state].label,
      tone: reviewStateWords[review.state].tone,
      body: review.body,
      at: review.submittedAt,
      when:
        review.submittedAt === null
          ? null
          : RelativeTime.since(review.submittedAt, this.now),
      url: review.url,
    }));
  }

  /** An entry GitHub gave no time sorts first. */
  private static millis(at: Date | null): number {
    return at?.getTime() ?? Number.NEGATIVE_INFINITY;
  }
}
