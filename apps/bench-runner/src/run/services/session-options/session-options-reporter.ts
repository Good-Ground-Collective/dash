import type { SDKMessage } from '@anthropic-ai/claude-agent-sdk/core';

import type { AgentQueryHandle } from '#src/run/definitions/agent-query/agent-query.ts';

/** Reports a session's models and commands as `session.options` lines. */
export interface SessionOptionsReporter {
  /**
   * Asks the session for its lists and returns without waiting for them. Nothing is printed once
   * `signal` has aborted.
   */
  collect(session: AgentQueryHandle, signal: AbortSignal): void;
  /**
   * Takes what a message says about the lists, and prints the line if that changed it. Nothing is
   * printed before both the session's lists and an `init` message have arrived.
   */
  observe(message: SDKMessage): void;
  /** Ends the reporting: nothing is printed afterwards. */
  close(): void;
}
