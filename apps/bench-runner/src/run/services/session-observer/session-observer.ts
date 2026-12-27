import type { SDKMessage } from '@anthropic-ai/claude-agent-sdk/core';

import type { RunContext } from '#src/run/services/task-run/agent-run-options/run-context.ts';
import type { FailedWork } from '#src/run/definitions/work-outcome/work-outcome.ts';

export interface SessionObserver {
  /** Records and reports what a message says about the run, and returns the failure it ends the run with, if any. */
  observe(
    message: SDKMessage,
    run: Pick<RunContext, 'start' | 'facts'>,
  ): FailedWork | null;
}
