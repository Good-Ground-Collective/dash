import { describe, expect, it, vi } from 'vitest';
import type { SlashCommand } from '#lib/api/tasks/task-chat-contracts.ts';
import { taskId } from '#lib/tasks/chat/__tests__/support/chat-samples.ts';
import { FakeChatBackend } from '#lib/tasks/chat/__tests__/support/fake-chat-backend.ts';
import { ChatCommandListSvelte } from '#lib/tasks/chat/composer/chat-command-list.svelte.ts';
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
    list.reread();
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

    list.reread();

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

    list.reread();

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
    list.reread();
    await vi.waitFor(() => expect(list.all).toHaveLength(1));

    first.resolve([ChatCommands.of('compact')]);
    await first.promise;

    expect(list.all.map(({ name }) => name)).toEqual(['review']);
  });
});
