import type { SDKUserMessage } from '@anthropic-ai/claude-agent-sdk/core';
import { describe, expect, it } from 'vitest';

import { AsyncChatInputQueue } from '#src/run/services/chat-input-queue/async-chat-input-queue.ts';

class QueueDrain {
  async all(queue: AsyncChatInputQueue): Promise<SDKUserMessage[]> {
    const messages: SDKUserMessage[] = [];
    for await (const message of queue.messages()) {
      messages.push(message);
    }
    return messages;
  }
}

const drainer = new QueueDrain();

describe('AsyncChatInputQueue', () => {
  it('stamps each message as human input with text then image blocks', async () => {
    const queue = new AsyncChatInputQueue();
    queue.push({
      text: 'Look',
      images: [{ mediaType: 'image/webp', data: 'AAAA' }],
    });
    queue.close();

    const messages = await drainer.all(queue);

    expect(messages).toEqual([
      {
        type: 'user',
        message: {
          role: 'user',
          content: [
            { type: 'text', text: 'Look' },
            {
              type: 'image',
              source: { type: 'base64', media_type: 'image/webp', data: 'AAAA' },
            },
          ],
        },
        parent_tool_use_id: null,
        origin: { kind: 'human' },
      },
    ]);
  });

  it('waits for a message pushed after the reader started', async () => {
    const queue = new AsyncChatInputQueue();
    const reading = drainer.all(queue);

    queue.push({ text: 'later', images: [] });
    queue.close();

    expect(await reading).toHaveLength(1);
  });

  it('ends once closed and drained, and ignores later pushes', async () => {
    const queue = new AsyncChatInputQueue();
    queue.push({ text: 'one', images: [] });
    queue.close();
    queue.push({ text: 'two', images: [] });

    expect(await drainer.all(queue)).toHaveLength(1);
  });
});
