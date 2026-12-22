import type { ArtifactLine } from '#src/protocol/contracts/artifact-line.schema.ts';
import type { AbortReason } from '#src/run/definitions/abort-reason/abort-reason.ts';
import type { SdkResultSummary } from '#src/run/definitions/sdk-result-summary/sdk-result-summary.ts';

/** How the version check, the query and the publishing of the answer ended, before it is turned into a `result` line. */
export type WorkOutcome =
  | {
      kind: 'finished';
      summary: SdkResultSummary | null;
      artifact: ArtifactLine | null;
    }
  | { kind: 'failed'; errors: string[]; failureCode: string }
  | { kind: 'aborted'; reason: AbortReason };

/**
 * How a chat session ended: like a task, or by closing its input after the idle timeout. An idle
 * end carries the spend and turn count of the last SDK result seen in this runner life, and
 * neither when no turn ended.
 */
export type SessionEnd =
  | WorkOutcome
  | {
      kind: 'idle';
      sessionId: string | undefined;
      costUsd?: number | undefined;
      numTurns?: number | undefined;
    };
