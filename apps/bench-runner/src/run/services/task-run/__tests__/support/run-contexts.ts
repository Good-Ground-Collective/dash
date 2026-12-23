import { StartLines } from '#src/protocol/__tests__/support/start-lines.ts';
import type { StartOverrides } from '#src/protocol/__tests__/support/start-lines.ts';
import { RunAbort } from '#src/run/services/run-abort/run-abort.ts';
import type { RunContext } from '#src/run/services/task-run/agent-run-options/run-context.ts';

/** Builds what a run hands to its options, from a `start` line. */
export class RunContexts {
  private readonly starts = new StartLines();

  /** A run that has not started a session; `overrides` replaces or adds `start` fields. */
  of(overrides: StartOverrides = {}): RunContext {
    return {
      start: this.starts.parsed(overrides),
      abort: new RunAbort(),
      facts: { sessionId: undefined, pluginErrors: [] },
    };
  }
}
