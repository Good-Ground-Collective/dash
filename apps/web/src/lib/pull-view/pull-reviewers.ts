import { z } from 'zod';
import type {
  PullDetails,
  PullReviewState,
} from '#lib/api/pull-details/pull-details-contracts.ts';
import { reviewStateWords } from '#lib/pull-view/pull-conversation.ts';
import type { PullReviewer } from '#lib/pull-view/pull-view-types.ts';

type BotVerdict = {
  state: 'approved' | 'changes_requested' | 'commented';
  submittedAt: Date;
} | null;

const botStates = {
  approved: 'APPROVED',
  changes_requested: 'CHANGES_REQUESTED',
  commented: 'COMMENTED',
} as const satisfies Record<NonNullable<BotVerdict>['state'], PullReviewState>;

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

  /** Those still asked, then those who reviewed. Someone who has reviewed is listed by their review, not their request; a team stays until it is no longer asked. */
  list(): PullReviewer[] {
    const reviewed = new Set(
      this.details.reviewers.map((reviewer) => reviewer.login.toLowerCase()),
    );
    const requested = this.details.requestedReviewers
      .filter(
        ({ kind, name }) =>
          kind === 'team' || !reviewed.has(name.toLowerCase()),
      )
      .map(({ kind, name }): PullReviewer => ({
        name,
        kind: kind === 'team' ? 'team' : 'person',
        stateLabel: null,
        tone: 'neutral',
        bot: false,
      }));
    const actual = this.details.reviewers.map((reviewer): PullReviewer => ({
      name: reviewer.login,
      kind: 'person',
      stateLabel: reviewStateWords[reviewer.state].label,
      tone: reviewStateWords[reviewer.state].tone,
      bot: this.isBot(reviewer),
    }));
    return [...requested, ...actual];
  }

  private isBot(reviewer: {
    state: PullReviewState;
    submittedAt: Date | null;
  }): boolean {
    const verdict = this.botVerdict;
    return (
      verdict !== null &&
      reviewer.submittedAt !== null &&
      botStates[verdict.state] === reviewer.state &&
      verdict.submittedAt.getTime() === reviewer.submittedAt.getTime()
    );
  }
}
