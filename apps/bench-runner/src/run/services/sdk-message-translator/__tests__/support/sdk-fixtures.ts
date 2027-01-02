import type {
  SDKMessage,
  SlashCommand,
} from '@anthropic-ai/claude-agent-sdk/core';

/** Builds SDK messages with only the fields the runner reads. */
export class SdkFixtures {
  init(props: {
    sessionId?: string;
    model?: string;
    permissionMode?: string;
    pluginErrors?: { plugin: string; type: string; message: string }[];
    terminalSlashCommands?: string[];
  }): SDKMessage {
    const message = {
      type: 'system',
      subtype: 'init',
      session_id: props.sessionId ?? 'session-1',
      model: props.model ?? 'claude-test',
      plugin_errors: props.pluginErrors,
      permissionMode: props.permissionMode ?? 'default',
      terminal_slash_commands: props.terminalSlashCommands,
    };
    // SAFETY: a fixture carrying only the fields the runner reads
    return message as SDKMessage;
  }

  commandsChanged(commands: SlashCommand[]): SDKMessage {
    const message = {
      type: 'system',
      subtype: 'commands_changed',
      commands,
      session_id: 'session-1',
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

  rateLimit(info: {
    status: unknown;
    utilization?: unknown;
    resetsAt?: number;
    rateLimitType?: unknown;
  }): SDKMessage {
    const message = {
      type: 'rate_limit_event',
      rate_limit_info: info,
      session_id: 'session-1',
    };
    // SAFETY: a fixture carrying only the fields the runner reads
    return message as SDKMessage;
  }

  textDelta(props: { text: string; parentToolUseId?: string }): SDKMessage {
    const message = {
      type: 'stream_event',
      parent_tool_use_id: props.parentToolUseId ?? null,
      session_id: 'session-1',
      event: {
        type: 'content_block_delta',
        index: 0,
        delta: { type: 'text_delta', text: props.text },
      },
    };
    // SAFETY: a fixture carrying only the fields the runner reads
    return message as SDKMessage;
  }

  assistant(props: {
    content: (
      | { type: 'text'; text: string }
      | { type: 'tool_use'; id: string; name: string; input: unknown }
    )[];
    parentToolUseId?: string;
    error?: string;
  }): SDKMessage {
    const message = {
      type: 'assistant',
      error: props.error,
      parent_tool_use_id: props.parentToolUseId ?? null,
      session_id: 'session-1',
      message: { role: 'assistant', content: props.content },
    };
    // SAFETY: a fixture carrying only the fields the runner reads
    return message as SDKMessage;
  }
}
