import type { BriefingTokens } from '#src/briefing/contracts/briefing-written.ts';
import type { SummaryFailureReason } from '#src/summaries/errors.ts';

/** A summary the model wrote, with what it cost. */
export interface SummaryWritten {
  text: string;
  model: string;
  tokens: BriefingTokens;
  costMicroUsd: number;
}

/** A failed summary: why, and whatever the provider had already billed. */
export interface SummaryFailure {
  reason: SummaryFailureReason;
  model: string | null;
  tokens: BriefingTokens;
  costMicroUsd: number;
}

/** How one summary ended. Both outcomes are recorded as spend. */
export type SummaryOutcome =
  | { status: 'written'; written: SummaryWritten }
  | { status: 'failed'; failure: SummaryFailure };
