import type { SDKMessage } from '@anthropic-ai/claude-agent-sdk/core';

import type { SessionLine } from '#src/protocol/contracts/session-line.schema.ts';
import type { SdkResultSummary } from '#src/run/definitions/sdk-result-summary/sdk-result-summary.ts';

export interface SdkMessageTranslator {
  /** The `session` line for a `system/init` message, otherwise null. */
  session(message: SDKMessage): SessionLine | null;
  /** The summary of a `result` message, otherwise null. */
  summary(message: SDKMessage): SdkResultSummary | null;
}
