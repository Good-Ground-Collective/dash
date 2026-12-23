import type { StartLine } from '#src/protocol/contracts/start-line.schema.ts';
import type { SessionFacts } from '#src/run/definitions/session-facts/session-facts.ts';
import type { RunAbort } from '#src/run/services/run-abort/run-abort.ts';

export interface RunContext {
  start: StartLine;
  abort: RunAbort;
  facts: SessionFacts;
}
