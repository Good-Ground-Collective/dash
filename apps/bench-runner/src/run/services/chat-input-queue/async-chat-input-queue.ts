import { randomUUID } from 'node:crypto';

import type {
  SDKMessageOrigin,
  SDKUserMessage,
} from '@anthropic-ai/claude-agent-sdk/core';

import type {
  ChatInput,
  ChatInputQueue,
} from '#src/run/services/chat-input-queue/chat-input-queue.ts';

export class AsyncChatInputQueue implements ChatInputQueue {
  private readonly pending: SDKUserMessage[] = [];
  private waiting: (() => void) | null = null;
  private closed = false;

  push(
    message: ChatInput,
    origin: SDKMessageOrigin = { kind: 'human' },
  ): boolean {
    if (this.closed) {
      return false;
    }
    this.pending.push(this.userMessage(message, origin));
    this.wake();
    return true;
  }

  hasUnread(): boolean {
    return this.pending.length > 0;
  }

  close(): void {
    this.closed = true;
    this.wake();
  }

  async *messages(): AsyncGenerator<SDKUserMessage> {
    for (;;) {
      const next = this.pending.shift();
      if (next !== undefined) {
        yield next;
      } else if (this.closed) {
        return;
      } else {
        await new Promise<void>((resolve) => {
          this.waiting = resolve;
        });
      }
    }
  }

  private wake(): void {
    const resolve = this.waiting;
    this.waiting = null;
    resolve?.();
  }

  /**
   * The images go before the text, since Claude Code reads a slash command only from the last
   * content block: with an image after it, `/name` would reach the model as plain text.
   */
  private userMessage(
    message: ChatInput,
    origin: SDKMessageOrigin,
  ): SDKUserMessage {
    const text =
      message.text === ''
        ? []
        : [{ type: 'text' as const, text: message.text }];
    const images = message.images.map((image) => ({
      type: 'image' as const,
      source: {
        type: 'base64' as const,
        media_type: image.mediaType,
        data: image.data,
      },
    }));
    const userMessage: SDKUserMessage = {
      type: 'user',
      message: { role: 'user', content: [...images, ...text] },
      parent_tool_use_id: null,
      origin,
    };
    if (message.sendNow === true) {
      return { ...userMessage, uuid: randomUUID(), priority: 'now' };
    }
    return message.priority === undefined
      ? userMessage
      : { ...userMessage, priority: message.priority };
  }
}
