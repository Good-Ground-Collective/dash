import { query } from '@anthropic-ai/claude-agent-sdk/core';
import type {
  Options,
  Query,
  SDKMessage,
  SDKResultMessage,
} from '@anthropic-ai/claude-agent-sdk/core';
import { z } from 'zod';

import type { MessageLine } from '#src/protocol/contracts/chat/message-line.schema.ts';
import { AsyncChatInputQueue } from '#src/run/services/chat-input-queue/async-chat-input-queue.ts';
import { SessionEndedError } from '#src/run/services/chat-settings/__tests__/support/claude-errors.ts';

const claudeChatPropsSchema = z.object({
  options: z.custom<Options>().describe('What the session is started with.'),
});

/** A chat on the real Claude Code, one turn at a time. */
export class ClaudeChat {
  readonly session: Query;
  /** Every message the turns read, oldest first. */
  readonly messages: SDKMessage[] = [];
  private readonly queue = new AsyncChatInputQueue();

  constructor(props: z.input<typeof claudeChatPropsSchema>) {
    const { options } = claudeChatPropsSchema.parse(props);
    this.session = query({ prompt: this.queue.messages(), options });
  }

  /** Sends one message and reads to the end of its turn; returns the turn's result. */
  async turn(
    text: string,
    images: MessageLine['images'] = [],
  ): Promise<SDKResultMessage> {
    this.queue.push({ text, images });
    for (;;) {
      const { value, done } = await this.session.next();
      if (done === true) {
        throw new SessionEndedError();
      }
      this.messages.push(value);
      if (value.type === 'result') {
        return value;
      }
    }
  }

  close(): void {
    this.queue.close();
    this.session.close();
  }
}
