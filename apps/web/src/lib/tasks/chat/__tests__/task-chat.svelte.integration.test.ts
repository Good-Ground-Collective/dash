import { describe, expect, it, vi } from 'vitest';
import { ChatHandStream } from '#lib/tasks/chat/__tests__/support/chat-hand-stream.ts';
import {
  taskId,
  threadId,
} from '#lib/tasks/chat/__tests__/support/chat-samples.ts';
import { ChatTasks } from '#lib/tasks/chat/__tests__/support/chat-tasks.ts';
import { FakeChatBackend } from '#lib/tasks/chat/__tests__/support/fake-chat-backend.ts';
import { ChatCommands } from '#lib/tasks/chat/composer/__tests__/support/chat-commands.ts';
import { TaskChatSvelte } from '#lib/tasks/chat/task-chat.svelte.ts';

class Chats {
  static choosing() {
    const backend = new FakeChatBackend();
    const task = ChatTasks.choosing();
    const chat = new TaskChatSvelte({
      taskId,
      initial: [],
      reads: backend,
      writes: backend,
      task: () => task,
    });
    return { backend, chat };
  }
}

describe('ChatModelSvelte in a chat', () => {
  it('goes with the next message and not with the one after', async () => {
    const { backend, chat } = Chats.choosing();

    chat.model.choose('opus');
    await chat.send('With Opus');
    await chat.send('And again');

    expect(backend.sentSettings).toEqual([{ model: 'opus' }, undefined]);
  });

  it('goes as it was when the send began, not as picked while images upload', async () => {
    const { backend, chat } = Chats.choosing();
    vi.spyOn(URL, 'createObjectURL').mockImplementation(() => 'blob:sent');

    chat.model.choose('opus');
    const taking = chat.send('See this', [new File(['bytes'], 'a.png')]);
    chat.model.choose('sonnet');
    await taking;

    expect(backend.sentSettings).toEqual([{ model: 'opus' }]);
    expect(chat.model.model).toBe('sonnet');
  });

  it('stays for the next try when the message is refused', async () => {
    const { backend, chat } = Chats.choosing();
    chat.model.chooseEffort('high');
    backend.refused = new TypeError('Failed to fetch');

    await chat.send('Lost');
    backend.refused = null;
    await chat.send('Taken');

    expect(backend.sentSettings).toEqual([{ effort: 'high' }]);
  });
});

describe('ChatCommandListSvelte in a chat', () => {
  it('reads again when its own chat says the options changed, and on a reconnect', async () => {
    const backend = new FakeChatBackend();
    const stream = new ChatHandStream();
    const chat = new TaskChatSvelte({
      taskId,
      initial: [],
      reads: backend,
      writes: backend,
      task: () => null,
    });
    chat.follow(stream);
    chat.commandList.boxFocused();
    backend.offered = [ChatCommands.of('compact')];

    stream.publish('task.session-options-updated', {
      taskId: '10000000-0000-4000-8000-0000000000c2',
      threadId,
    });
    stream.open(false);
    expect(backend.commandReads).toBe(1);

    stream.publish('task.session-options-updated', { taskId, threadId });
    await vi.waitFor(() => expect(chat.commandList.all).toHaveLength(1));
    stream.open(true);

    expect(backend.commandReads).toBe(3);
  });
});
