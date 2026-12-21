import type { SDKMessage } from '@anthropic-ai/claude-agent-sdk/core';

import type { SessionLine } from '#src/protocol/contracts/session-line.schema.ts';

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

export interface SdkMessageTranslator {
  /** The `session` line for a `system/init` message, otherwise null. */
  session(message: SDKMessage): SessionLine | null;
  /** The summary of a `result` message, otherwise null. */
  summary(message: SDKMessage): SdkResultSummary | null;
}
