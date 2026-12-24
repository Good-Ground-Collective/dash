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
  it('stamps a message with the origin it is pushed with', async () => {
    const queue = new AsyncChatInputQueue();
    queue.push({ text: 'Go on', images: [] }, { kind: 'auto-continuation' });
    queue.close();

    const [message] = await drainer.all(queue);

    expect(message?.origin).toEqual({ kind: 'auto-continuation' });
  });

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
              source: {
                type: 'base64',
                media_type: 'image/webp',
                data: 'AAAA',
              },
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

describe('AsyncChatInputQueue acceptance', () => {
  it('returns true for a push before close and false after', () => {
    const queue = new AsyncChatInputQueue();

    expect(queue.push({ text: 'one', images: [] })).toBe(true);
    queue.close();

    expect(queue.push({ text: 'two', images: [] })).toBe(false);
  });

  it('reports a message as unread until the reader takes it', async () => {
    const queue = new AsyncChatInputQueue();
    queue.push({ text: 'one', images: [] });
    expect(queue.hasUnread()).toBe(true);

    await queue.messages().next();

    expect(queue.hasUnread()).toBe(false);
  });
});

describe('AsyncChatInputQueue priority', () => {
  it('gives only a sendNow message a priority and a uuid', async () => {
    const queue = new AsyncChatInputQueue();
    queue.push({ text: 'When you can', images: [], sendNow: false });
    queue.push({ text: 'Now', images: [], sendNow: true });
    queue.close();

    const [ordinary, urgent] = await drainer.all(queue);

    expect(ordinary).not.toHaveProperty('priority');
    expect(ordinary).not.toHaveProperty('uuid');
    expect(urgent).toMatchObject({
      priority: 'now',
      uuid: expect.stringMatching(/^[0-9a-f-]{36}$/),
      origin: { kind: 'human' },
    });
  });
});
