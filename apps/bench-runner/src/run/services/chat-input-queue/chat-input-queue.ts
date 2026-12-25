import type {
  SDKMessageOrigin,
  SDKUserMessage,
} from '@anthropic-ai/claude-agent-sdk/core';

import type { MessageLine } from '#src/protocol/contracts/chat/message-line.schema.ts';

/**
 * What a message pushed to the session holds. `sendNow` is left out for one read in turn, and
 * `priority` for one the SDK may order as it likes; `sendNow` wins over `priority`.
 */
export type ChatInput = Pick<MessageLine, 'text' | 'images'> &
  Partial<Pick<MessageLine, 'sendNow'>> &
  Partial<Pick<SDKUserMessage, 'priority'>>;

export interface ChatInputQueue {
  /**
   * Queues one message, from the owner unless `origin` says otherwise; returns false, queueing
   * nothing, once the queue is closed.
   */
  push(message: ChatInput, origin?: SDKMessageOrigin): boolean;
  /** Whether a queued message is still waiting for the SDK to read it. */
  hasUnread(): boolean;
  /** Ends the stream once what is queued has been read, so the SDK closes its input cleanly. */
  close(): void;
  /** The queued messages as the SDK reads them, each stamped with where it came from. */
  messages(): AsyncGenerator<SDKUserMessage>;
}
