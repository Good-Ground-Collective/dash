import type {
  Options,
  Query,
  SDKMessage,
  SDKUserMessage,
} from '@anthropic-ai/claude-agent-sdk/core';

/** What the runner uses of the object `query()` returns. */
export type AgentQueryHandle = Pick<
  Query,
  'interrupt' | 'setModel' | 'applyFlagSettings' | 'initializationResult'
> &
  AsyncIterable<SDKMessage>;

/** The SDK's `query()`, reduced to what the runner calls. */
export type AgentQuery = (params: {
  prompt: string | AsyncIterable<SDKUserMessage>;
  options: Options;
}) => AgentQueryHandle;
