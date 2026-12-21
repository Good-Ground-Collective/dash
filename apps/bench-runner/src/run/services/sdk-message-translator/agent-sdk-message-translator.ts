import type { SDKMessage } from '@anthropic-ai/claude-agent-sdk/core';

import type { SessionLine } from '#src/protocol/contracts/session-line.schema.ts';
import type { SdkResultSummary } from '#src/run/definitions/sdk-result-summary/sdk-result-summary.ts';
import type { SdkMessageTranslator } from '#src/run/services/sdk-message-translator/sdk-message-translator.ts';

export class AgentSdkMessageTranslator implements SdkMessageTranslator {
  session(message: SDKMessage): SessionLine | null {
    if (message.type !== 'system' || message.subtype !== 'init') {
      return null;
    }
    return {
      type: 'session',
      sessionId: message.session_id,
      model: message.model,
      pluginErrors: (message.plugin_errors ?? []).map((error) => ({
        plugin: error.plugin,
        message: error.message,
      })),
    };
  }

  summary(message: SDKMessage): SdkResultSummary | null {
    if (message.type !== 'result') {
      return null;
    }
    const common = {
      sessionId: message.session_id,
      costUsd: message.total_cost_usd,
      numTurns: message.num_turns,
      durationMs: message.duration_ms,
    };
    if (message.subtype === 'success') {
      return {
        ...common,
        succeeded: !message.is_error,
        answer: message.result,
        errors: message.is_error ? [message.result] : [],
      };
    }
    return {
      ...common,
      succeeded: false,
      answer: '',
      errors:
        message.errors.length > 0
          ? message.errors
          : [`The agent stopped with ${message.subtype}`],
    };
  }
}
