import type { SdkResultSummary } from '#src/run/services/sdk-message-translator/sdk-message-translator.ts';
import type { AbortReason } from '#src/run/services/run-abort/run-abort.ts';

/** How the version check and the query ended, before it is turned into a `result` line. */
export type WorkOutcome =
  | { kind: 'finished'; summary: SdkResultSummary | null }
  | { kind: 'failed'; errors: string[]; failureCode: string }
  | { kind: 'aborted'; reason: AbortReason };

/** What the runner learned from the SDK while the query ran. */
export interface SessionFacts {
  sessionId: string | undefined;
  pluginErrors: { plugin: string; message: string }[];
}
