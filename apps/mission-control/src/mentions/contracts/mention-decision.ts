import type { BriefingTokens } from '#src/briefing/contracts/briefing-written.ts';

/** What the Decisions API made of one mention, with what the call cost. */
export interface MentionDecision {
  model: string;
  actionableProbability: number;
  urgencyScore: number;
  urgency: number;
  tokens: BriefingTokens;
  costMicroUsd: number;
}
