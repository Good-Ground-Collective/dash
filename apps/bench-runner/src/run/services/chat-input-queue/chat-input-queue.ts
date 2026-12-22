import type { SDKUserMessage } from '@anthropic-ai/claude-agent-sdk/core';

import type { MessageLine } from '#src/protocol/contracts/chat/message-line.schema.ts';

export interface ChatInputQueue {
  /** Queues one owner message; returns false, queueing nothing, once the queue is closed. */
  push(message: Pick<MessageLine, 'text' | 'images'>): boolean;
  /** Whether a queued message is still waiting for the SDK to read it. */
  hasUnread(): boolean;
  /** Ends the stream once what is queued has been read, so the SDK closes its input cleanly. */
  close(): void;
  /** The owner messages as the SDK reads them, each stamped as human input. */
  messages(): AsyncGenerator<SDKUserMessage>;
}
