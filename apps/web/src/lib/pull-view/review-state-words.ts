import type { PullReviewState } from '#lib/api/pull-details/pull-details-contracts.ts';
import type { ConversationEntry } from '#lib/pull-view/pull-view-types.ts';

interface ReviewStateWording {
  label: string;
  tone: ConversationEntry['tone'];
}

/**
 * How a review state reads, and the tone that marks it. The switch is exhaustive with no default,
 * so a state added to the contract fails the typecheck until it is worded here.
 */
export class ReviewStateWords {
  static of(state: PullReviewState): ReviewStateWording {
    switch (state) {
      case 'APPROVED':
        return { label: 'Approved', tone: 'ok' };
      case 'CHANGES_REQUESTED':
        return { label: 'Changes requested', tone: 'warn' };
      case 'COMMENTED':
        return { label: 'Commented', tone: 'neutral' };
      case 'DISMISSED':
        return { label: 'Dismissed', tone: 'neutral' };
    }
  }
}
