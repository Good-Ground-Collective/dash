import { z } from 'zod';
import type { PullDetails } from '#lib/api/pull-details/pull-details-contracts.ts';
import { RelativeTime } from '#lib/github-feed/relative-time.ts';
import { ReviewStateWords } from '#lib/pull-view/review-state-words.ts';
import type {
  ConversationEntry,
  PullConversationSummary,
} from '#lib/pull-view/pull-view-types.ts';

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
      bodyHtml: comment.bodyHtml,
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
      stateLabel: ReviewStateWords.of(review.state).label,
      tone: ReviewStateWords.of(review.state).tone,
      body: review.body,
      bodyHtml: review.bodyHtml,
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
