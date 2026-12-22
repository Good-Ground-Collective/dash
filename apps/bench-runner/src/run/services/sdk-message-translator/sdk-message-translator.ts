import type { SDKMessage } from '@anthropic-ai/claude-agent-sdk/core';

import type { RateLimitLine } from '#src/protocol/contracts/rate-limit-line.schema.ts';
import type { SessionLine } from '#src/protocol/contracts/session-line.schema.ts';
import type { SdkResultSummary } from '#src/run/definitions/sdk-result-summary/sdk-result-summary.ts';
import type { FailedWork } from '#src/run/definitions/work-outcome/work-outcome.ts';

export interface SdkMessageTranslator {
  /** The `session` line for a `system/init` message, otherwise null. */
  session(message: SDKMessage): SessionLine | null;
  /** The `rate_limit` line for a `rate_limit_event` whose status Dash knows, otherwise null. */
  rateLimit(message: SDKMessage): RateLimitLine | null;
  /** How the run failed, when the message alone says it cannot go on, otherwise null. */
  failure(message: SDKMessage): FailedWork | null;
  /** The summary of a `result` message, otherwise null. */
  summary(message: SDKMessage): SdkResultSummary | null;
}
