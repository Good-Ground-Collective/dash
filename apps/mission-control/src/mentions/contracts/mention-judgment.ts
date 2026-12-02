import type { BriefingTokens } from '#src/briefing/contracts/briefing-written.ts';
import type { MentionDecision } from '#src/mentions/contracts/mention-decision.ts';

/** A failed call: why, and whatever the provider had already billed. */
export interface MentionCallFailure {
  reason: 'refused' | 'unreadable' | 'provider';
  model: string | null;
  tokens: BriefingTokens;
  costMicroUsd: number;
}

/** How judging one mention ended. It holds plain data only, so a durable step can keep it. */
export type MentionJudgment =
  | { status: 'classified'; decision: MentionDecision }
  | { status: 'unclassified'; reason: 'not_configured' | 'budget_reached' }
  | { status: 'failed'; failure: MentionCallFailure };
