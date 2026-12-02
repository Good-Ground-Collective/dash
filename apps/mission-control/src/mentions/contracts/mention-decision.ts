import type { BriefingTokens } from '#src/briefing/contracts/briefing-written.ts';

/** What the Decisions API made of one mention, with what the call cost. */
export interface MentionDecision {
  model: string;
  actionableProbability: number;
  urgencyScore: number;
  urgency: number;
  /** The model's probability of each of the five urgency levels, lowest first, or `null` when the response gave none. */
  urgencyProbabilities: number[] | null;
  tokens: BriefingTokens;
  costMicroUsd: number;
}
