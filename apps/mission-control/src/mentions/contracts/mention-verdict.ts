/** What a person decided about a judged mention, which outranks the classifier. */
export type MentionVerdictOverride = 'show' | 'hide';

/** Why a mention was shown without being judged: no OpenAI key, the month's budget used up, or the call failed and will be tried again. */
export type MentionFallbackReason =
  'not_configured' | 'budget_reached' | 'failed';

/** What the classifier made of a stored mention, and what the person decided about it. */
export interface MentionVerdict {
  mentionId: string;
  outcome: 'classified' | 'unclassified';
  fallbackReason: MentionFallbackReason | null;
  actionableProbability: number | null;
  urgencyScore: number | null;
  urgency: number | null;
  /** The probability of each of the five urgency levels, lowest first, when the response carried them. */
  urgencyProbabilities: number[] | null;
  model: string | null;
  attempts: number;
  decidedAt: Date;
  override: MentionVerdictOverride | null;
  overriddenAt: Date | null;
}
