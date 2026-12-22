import type { SDKMessage } from '@anthropic-ai/claude-agent-sdk/core';
import { z } from 'zod';

import type { OutputLine } from '#src/protocol/contracts/output-line.ts';
import type { TextDeltaLine } from '#src/protocol/contracts/chat/text-delta-line.schema.ts';
import type { TextLine } from '#src/protocol/contracts/chat/text-line.schema.ts';
import type { ToolLine } from '#src/protocol/contracts/chat/tool-line.schema.ts';
import type { TurnEndLine } from '#src/protocol/contracts/chat/turn-end-line.schema.ts';
import type { ChatMessageTranslator } from '#src/run/services/chat-message-translator/chat-message-translator.ts';
import type { TextTruncator } from '#src/run/services/text-truncator/text-truncator.ts';
import { Utf8TextTruncator } from '#src/run/services/text-truncator/utf8-text-truncator.ts';

const agentChatMessageTranslatorPropsSchema = z.object({
  textLimitBytes: z
    .number()
    .int()
    .positive()
    .describe('The most bytes of one finished text block a line carries.'),
  toolInputLimitBytes: z
    .number()
    .int()
    .positive()
    .describe('The most bytes of a tool input a line carries.'),
  lineLimitBytes: z
    .number()
    .int()
    .positive()
    .describe('The most bytes a whole line may take once written.'),
  errorLimitBytes: z
    .number()
    .int()
    .positive()
    .describe('The most bytes of one turn error a line carries.'),
  errorLimitCount: z
    .number()
    .int()
    .positive()
    .describe('The most errors a turn.end line carries.'),
});

export class AgentChatMessageTranslator implements ChatMessageTranslator {
  private readonly props: z.output<
    typeof agentChatMessageTranslatorPropsSchema
  >;
  private readonly truncator: TextTruncator = new Utf8TextTruncator();

  constructor(props: z.input<typeof agentChatMessageTranslatorPropsSchema>) {
    this.props = agentChatMessageTranslatorPropsSchema.parse(props);
  }

  delta(message: SDKMessage): string | null {
    if (
      message.type !== 'stream_event' ||
      message.parent_tool_use_id !== null ||
      message.event.type !== 'content_block_delta' ||
      message.event.delta.type !== 'text_delta'
    ) {
      return null;
    }
    return message.event.delta.text;
  }

  deltaLine(text: string): TextDeltaLine {
    return this.fitted(
      this.props.textLimitBytes,
      text,
      (fitted): TextDeltaLine => ({ type: 'text.delta', text: fitted }),
    );
  }

  blocks(message: SDKMessage): (TextLine | ToolLine)[] {
    if (message.type !== 'assistant' || message.parent_tool_use_id !== null) {
      return [];
    }
    const lines: (TextLine | ToolLine)[] = [];
    for (const block of message.message.content) {
      if (block.type === 'text') {
        lines.push(
          this.fitted(
            this.props.textLimitBytes,
            block.text,
            (text): TextLine => ({ type: 'text', text }),
          ),
        );
      } else if (block.type === 'tool_use') {
        lines.push(
          this.toolLine(block.name, JSON.stringify(block.input) ?? 'null'),
        );
      }
    }
    return lines;
  }

  turnEnd(message: SDKMessage, interrupted: boolean): TurnEndLine | null {
    if (message.type !== 'result') {
      return null;
    }
    const base = {
      type: 'turn.end' as const,
      sessionId: message.session_id,
      costUsd: message.total_cost_usd,
      numTurns: message.num_turns,
      durationMs: message.duration_ms,
    };
    if (message.subtype === 'success') {
      return message.is_error
        ? { ...base, outcome: 'failed', errors: this.errors([message.result]) }
        : { ...base, outcome: 'completed', errors: [] };
    }
    if (interrupted && message.subtype === 'error_during_execution') {
      return { ...base, outcome: 'interrupted', errors: [] };
    }
    return {
      ...base,
      outcome: 'failed',
      errors: this.errors(
        message.errors.length > 0
          ? message.errors
          : [`The agent stopped with ${message.subtype}`],
      ),
    };
  }

  private toolLine(toolName: string, json: string): ToolLine {
    return this.fitted(
      this.props.toolInputLimitBytes,
      json,
      (fitted): ToolLine => ({
        type: 'tool',
        toolName,
        input: fitted,
        truncated: fitted.length < json.length,
      }),
    );
  }

  private errors(errors: string[]): string[] {
    return errors
      .slice(0, this.props.errorLimitCount)
      .map((error) =>
        this.truncator.truncate(error, this.props.errorLimitBytes),
      );
  }

  /**
   * Cuts `text` to `limitBytes`, then keeps halving the cut while JSON escaping still pushes
   * the written line over the stdout limit.
   */
  private fitted<Line extends OutputLine>(
    limitBytes: number,
    text: string,
    build: (fitted: string) => Line,
  ): Line {
    let limit = limitBytes;
    for (;;) {
      const line = build(this.truncator.truncate(text, limit));
      if (
        limit <= 1 ||
        Buffer.byteLength(JSON.stringify(line)) < this.props.lineLimitBytes
      ) {
        return line;
      }
      limit = Math.floor(limit / 2);
    }
  }
}
