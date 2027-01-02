import type {
  SDKMessage,
  SlashCommand,
} from '@anthropic-ai/claude-agent-sdk/core';

import type { RateLimitLine } from '#src/protocol/contracts/rate-limit-line.schema.ts';
import type { SessionLine } from '#src/protocol/contracts/session-line.schema.ts';
import type { SdkResultSummary } from '#src/run/definitions/sdk-result-summary/sdk-result-summary.ts';
import type { FailedWork } from '#src/run/definitions/work-outcome/work-outcome.ts';
import { rateLimitReadingSchema } from '#src/run/services/sdk-message-translator/rate-limit-reading.schema.ts';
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

  commandsChanged(message: SDKMessage): SlashCommand[] | null {
    return message.type === 'system' && message.subtype === 'commands_changed'
      ? message.commands
      : null;
  }

  terminalCommands(message: SDKMessage): string[] | null {
    return message.type === 'system' && message.subtype === 'init'
      ? (message.terminal_slash_commands ?? [])
      : null;
  }

  rateLimit(message: SDKMessage): RateLimitLine | null {
    if (message.type !== 'rate_limit_event') {
      return null;
    }
    const reading = rateLimitReadingSchema.safeParse(message.rate_limit_info);
    return reading.success
      ? {
          type: 'rate_limit',
          ...reading.data,
          observedAt: new Date().toISOString(),
        }
      : null;
  }

  failure(message: SDKMessage): FailedWork | null {
    if (
      message.type !== 'assistant' ||
      message.error !== 'authentication_failed'
    ) {
      return null;
    }
    return {
      kind: 'failed',
      failureCode: 'claude_auth_failed',
      errors: ['Claude refused the token of this run'],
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
