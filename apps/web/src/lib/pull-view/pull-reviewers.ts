import { z } from 'zod';
import type {
  PullDetails,
  PullReview,
  PullReviewState,
} from '#lib/api/pull-details/pull-details-contracts.ts';
import { ReviewStateWords } from '#lib/pull-view/review-state-words.ts';
import type { PullReviewer } from '#lib/pull-view/pull-view-types.ts';

type BotVerdict = {
  state: 'approved' | 'changes_requested' | 'commented';
  submittedAt: Date;
} | null;

const botStates = new Map<NonNullable<BotVerdict>['state'], PullReviewState>([
  ['approved', 'APPROVED'],
  ['changes_requested', 'CHANGES_REQUESTED'],
  ['commented', 'COMMENTED'],
]);

type ReviewStamp = {
  state: PullReviewState;
  submittedAt: Date | null;
};

const reviewersPropsSchema = z.object({
  details: z.custom<PullDetails>(),
  botVerdict: z
    .custom<BotVerdict>()
    .describe(
      'The review bot’s latest review as the feed stored it, or null. A reviewer whose latest review is that one is the bot.',
    ),
});

/** Who is asked to review a pull request and who has, with each reviewer's latest state. */
export class PullReviewers {
  private readonly details: PullDetails;
  private readonly botVerdict: BotVerdict;

  constructor(props: z.input<typeof reviewersPropsSchema>) {
    const valid = reviewersPropsSchema.parse(props);
    this.details = valid.details;
    this.botVerdict = valid.botVerdict;
  }

  /**
   * Everyone still asked, then everyone who reviewed. Someone asked again after reviewing is listed
   * twice, as requested and by their earlier review. A reviewer who only commented appears in the
   * reviews, not the reviewers, and is listed by their latest review.
   */
  list(): PullReviewer[] {
    const requested = this.details.requestedReviewers.map(
      ({ kind, name }): PullReviewer => ({
        name,
        kind: kind === 'team' ? 'team' : 'person',
        stateLabel: null,
        tone: 'neutral',
        bot: false,
      }),
    );

    const listed = new Set(
      this.details.reviewers.map((reviewer) => reviewer.login.toLowerCase()),
    );
    const commenters = new Map<string, PullReview>();
    for (const review of this.details.reviews) {
      const login = review.author.login.toLowerCase();
      if (listed.has(login)) continue;
      const latest = commenters.get(login);
      if (latest === undefined || PullReviewers.isLater(review, latest)) {
        commenters.set(login, review);
      }
    }

    const reviewed = this.details.reviewers.map((reviewer): PullReviewer => ({
      name: reviewer.login,
      kind: 'person',
      stateLabel: ReviewStateWords.of(reviewer.state).label,
      tone: ReviewStateWords.of(reviewer.state).tone,
      bot: this.isBot({ login: reviewer.login, own: reviewer }),
    }));

    const commented = [...commenters.values()].map((review): PullReviewer => ({
      name: review.author.login,
      kind: 'person',
      stateLabel: ReviewStateWords.of(review.state).label,
      tone: ReviewStateWords.of(review.state).tone,
      bot: this.isBot({ login: review.author.login, own: review }),
    }));

    return [...requested, ...reviewed, ...commented];
  }

  /** The bot's stored verdict is its latest review, which may sit in `reviews` rather than `reviewers`. */
  private isBot(props: { login: string; own: ReviewStamp }): boolean {
    const login = props.login.toLowerCase();
    const latest = this.details.reviews
      .filter((review) => review.author.login.toLowerCase() === login)
      .reduce<PullReview | null>(
        (best, review) =>
          best === null || PullReviewers.isLater(review, best) ? review : best,
        null,
      );
    return (
      this.isVerdict(props.own) || (latest !== null && this.isVerdict(latest))
    );
  }

  private isVerdict(entry: ReviewStamp): boolean {
    const verdict = this.botVerdict;
    return (
      verdict !== null &&
      entry.submittedAt !== null &&
      botStates.get(verdict.state) === entry.state &&
      verdict.submittedAt.getTime() === entry.submittedAt.getTime()
    );
  }

  /** A review GitHub gave no time counts as earlier; a tie goes to the one listed later. */
  private static isLater(candidate: PullReview, other: PullReview): boolean {
    const at = candidate.submittedAt?.getTime() ?? Number.NEGATIVE_INFINITY;
    const before = other.submittedAt?.getTime() ?? Number.NEGATIVE_INFINITY;
    return at >= before;
  }
}
