import type { PullReviewState } from '#lib/api/pull-details/pull-details-contracts.ts';
import type { ConversationEntry } from '#lib/pull-view/pull-view-types.ts';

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
