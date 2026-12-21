import type { SDKMessage } from '@anthropic-ai/claude-agent-sdk/core';

/** Builds SDK messages with only the fields the runner reads. */
export class SdkFixtures {
  init(props: {
    sessionId?: string;
    model?: string;
    pluginErrors?: { plugin: string; type: string; message: string }[];
  }): SDKMessage {
    const message = {
      type: 'system',
      subtype: 'init',
      session_id: props.sessionId ?? 'session-1',
      model: props.model ?? 'claude-test',
      plugin_errors: props.pluginErrors,
    };
    // SAFETY: a fixture carrying only the fields the runner reads
    return message as SDKMessage;
  }

  success(props: { result: string; isError?: boolean }): SDKMessage {
    const message = {
      type: 'result',
      subtype: 'success',
      is_error: props.isError ?? false,
      result: props.result,
      session_id: 'session-1',
      total_cost_usd: 0.25,
      num_turns: 3,
      duration_ms: 1234,
    };
    // SAFETY: a fixture carrying only the fields the runner reads
    return message as SDKMessage;
  }

  failure(props: { errors: string[] }): SDKMessage {
    const message = {
      type: 'result',
      subtype: 'error_during_execution',
      is_error: true,
      errors: props.errors,
      session_id: 'session-1',
      total_cost_usd: 0.5,
      num_turns: 2,
      duration_ms: 99,
    };
    // SAFETY: a fixture carrying only the fields the runner reads
    return message as SDKMessage;
  }
}
