/** What the SDK's final `result` message says, reduced to what the runner reports. */
export interface SdkResultSummary {
  succeeded: boolean;
  sessionId: string;
  answer: string;
  errors: string[];
  costUsd: number;
  numTurns: number;
  durationMs: number;
}
