import type { Options } from '@anthropic-ai/claude-agent-sdk/core';

import type { RunContext } from '#src/run/services/task-run/agent-run-options/run-context.ts';

export interface AgentRunOptions {
  /** The options a research query runs with. */
  research(context: RunContext): Options;
  /** The research options with chat instructions, streamed text, and the session to resume when there is one. */
  chat(context: RunContext): Options;
}
