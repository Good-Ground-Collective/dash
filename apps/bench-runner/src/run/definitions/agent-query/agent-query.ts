import type { Options, SDKMessage } from '@anthropic-ai/claude-agent-sdk/core';

/** The SDK's `query()`, reduced to what the runner calls. */
export type AgentQuery = (params: {
  prompt: string;
  options: Options;
}) => AsyncIterable<SDKMessage>;
