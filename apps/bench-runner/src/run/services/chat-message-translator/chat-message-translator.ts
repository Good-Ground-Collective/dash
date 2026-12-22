import type { SDKMessage } from '@anthropic-ai/claude-agent-sdk/core';

import type { TextDeltaLine } from '#src/protocol/contracts/chat/text-delta-line.schema.ts';
import type { TextLine } from '#src/protocol/contracts/chat/text-line.schema.ts';
import type { ToolLine } from '#src/protocol/contracts/chat/tool-line.schema.ts';
import type { TurnEndLine } from '#src/protocol/contracts/chat/turn-end-line.schema.ts';

export interface ChatMessageTranslator {
  /** The streamed text of a main-session `text_delta` stream event, otherwise null. */
  delta(message: SDKMessage): string | null;
  /** The `text.delta` line for coalesced text, cut so the line stays under the stdout limit. */
  deltaLine(text: string): TextDeltaLine;
  /** One `text` line per text block and one `tool` line per tool call of a main-session assistant message. */
  blocks(message: SDKMessage): (TextLine | ToolLine)[];
  /** The `turn.end` line of a `result` message, otherwise null. `interrupted` says an interrupt was requested during the turn. */
  turnEnd(message: SDKMessage, interrupted: boolean): TurnEndLine | null;
}
