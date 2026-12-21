import type { AbortReason } from '#src/run/definitions/abort-reason/abort-reason.ts';
import type { SdkResultSummary } from '#src/run/definitions/sdk-result-summary/sdk-result-summary.ts';

/** How the version check and the query ended, before it is turned into a `result` line. */
export type WorkOutcome =
  | { kind: 'finished'; summary: SdkResultSummary | null }
  | { kind: 'failed'; errors: string[]; failureCode: string }
  | { kind: 'aborted'; reason: AbortReason };
