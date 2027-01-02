import { describe, expect, it, vi } from 'vitest';
import type { SlashCommand } from '#lib/api/tasks/task-chat-contracts.ts';
import { ChatHandStream } from '#lib/tasks/chat/__tests__/support/chat-hand-stream.ts';
import {
  taskId,
  threadId,
} from '#lib/tasks/chat/__tests__/support/chat-samples.ts';
import { FakeChatBackend } from '#lib/tasks/chat/__tests__/support/fake-chat-backend.ts';
import { ChatCommandListSvelte } from '#lib/tasks/chat/composer/chat-command-list.svelte.ts';
import { TaskChatSvelte } from '#lib/tasks/chat/task-chat.svelte.ts';
import { ChatCommands } from '#lib/tasks/chat/composer/__tests__/support/chat-commands.ts';

class Lists {
  static offering(...names: string[]) {
    const backend = new FakeChatBackend();
    backend.offered = names.map((name) => ChatCommands.of(name));
    const list = new ChatCommandListSvelte({ taskId, reads: backend });
    return { backend, list };
  }
}

describe('ChatCommandListSvelte', () => {
  it('reads once, when the box first has focus', async () => {
    const { backend, list } = Lists.offering('compact');
    list.changed();
    expect([backend.commandReads, list.all]).toEqual([0, []]);

    list.boxFocused();
    list.boxFocused();
    await vi.waitFor(() => expect(list.all).toHaveLength(1));

    expect(backend.commandReads).toBe(1);
  });

  it('reads again when the chat says they changed', async () => {
    const { backend, list } = Lists.offering('compact');
    list.boxFocused();
    await vi.waitFor(() => expect(list.all).toHaveLength(1));
    backend.offered = [ChatCommands.of('clear'), ChatCommands.of('review')];

    list.changed();

    await vi.waitFor(() => expect(list.all).toHaveLength(2));
  });

  it('is left empty by a failed first read', async () => {
    const { backend, list } = Lists.offering('compact');
    backend.failing = true;

    list.boxFocused();
    await vi.waitFor(() => expect(backend.commandReads).toBe(1));

    expect(list.all).toEqual([]);
  });

  it('is emptied by a failed later read', async () => {
    const { backend, list } = Lists.offering('compact');
    list.boxFocused();
    await vi.waitFor(() => expect(list.all).toHaveLength(1));
    backend.failing = true;

    list.changed();

    await vi.waitFor(() => expect(list.all).toEqual([]));
  });

  it('keeps the answer of the latest read when an earlier one answers after it', async () => {
    const first = Promise.withResolvers<SlashCommand[]>();
    const answers = [
      first.promise,
      Promise.resolve([ChatCommands.of('review')]),
    ];
    const list = new ChatCommandListSvelte({
      taskId,
      reads: { commands: () => answers.shift() ?? Promise.resolve([]) },
    });
    list.boxFocused();
    list.changed();
    await vi.waitFor(() => expect(list.all).toHaveLength(1));

    first.resolve([ChatCommands.of('compact')]);
    await first.promise;

    expect(list.all.map(({ name }) => name)).toEqual(['review']);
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
