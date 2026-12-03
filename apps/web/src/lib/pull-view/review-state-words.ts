import type { PullReviewState } from '#lib/api/pull-details/pull-details-contracts.ts';
import type { ConversationEntry } from '#lib/pull-view/pull-view-types.ts';

interface ReviewStateWording {
  label: string;
  tone: ConversationEntry['tone'];
}

const wordsByState = new Map<PullReviewState, ReviewStateWording>([
  ['APPROVED', { label: 'Approved', tone: 'ok' }],
  ['CHANGES_REQUESTED', { label: 'Changes requested', tone: 'warn' }],
  ['COMMENTED', { label: 'Commented', tone: 'neutral' }],
  ['DISMISSED', { label: 'Dismissed', tone: 'neutral' }],
]);

/**
 * How a review state reads, and the tone that marks it. The map covers every state the contract
 * knows; the fallback only guards a state GitHub adds before the contract learns it.
 */
export class ReviewStateWords {
  static of(state: PullReviewState): ReviewStateWording {
    return wordsByState.get(state) ?? { label: state, tone: 'neutral' };
  }
}
