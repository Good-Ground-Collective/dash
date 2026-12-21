import type { ResultLine } from '#src/protocol/contracts/result-line.schema.ts';
import type { SessionFacts } from '#src/run/definitions/session-facts/session-facts.ts';
import type { WorkOutcome } from '#src/run/definitions/work-outcome/work-outcome.ts';

export interface TaskResultBuilder {
  /** The one `result` line that reports how the run ended. */
  build(props: {
    outcome: WorkOutcome;
    facts: SessionFacts;
    elapsedMs: number;
  }): ResultLine;
}
