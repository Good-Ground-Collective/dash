import type { ArtifactLine } from '#src/protocol/contracts/artifact-line.schema.ts';
import type { AbortReason } from '#src/run/definitions/abort-reason/abort-reason.ts';
import type { SdkResultSummary } from '#src/run/definitions/sdk-result-summary/sdk-result-summary.ts';

/** A run that ended on an error the runner saw, with the code the `result` line reports. */
export interface FailedWork {
  kind: 'failed';
  errors: string[];
  failureCode: string;
}

/**
 * What one runner life of a chat session leaves to report. `costUsd` is the session-cumulative
 * `total_cost_usd` of the last SDK result of this life, unchanged, and `numTurns` the sum of every
 * result's own `num_turns` in this life. It carries neither when no turn ended. The daemon takes
 * the latest life's `costUsd` and sums `numTurns` across lives.
 */
export interface ChatLife {
  sessionId: string | undefined;
  costUsd?: number | undefined;
  numTurns?: number | undefined;
}

/**
 * How the version check, the query and the publishing of the answer ended, before it is turned into
 * a `result` line. A mission chat ends as `mission-ended` once flight-rules reports the mission
 * over, which becomes a `done` result line.
 */
export type WorkOutcome =
  | {
      kind: 'finished';
      summary: SdkResultSummary | null;
      artifact: ArtifactLine | null;
    }
  | FailedWork
  | { kind: 'aborted'; reason: AbortReason }
  | ({ kind: 'mission-ended' } & ChatLife);

/** How a chat session ended: like a task, or by closing its input after the idle timeout. */
export type SessionEnd = WorkOutcome | ({ kind: 'idle' } & ChatLife);
