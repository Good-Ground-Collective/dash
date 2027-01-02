import { describe, expect, it, vi } from 'vitest';
import { MissionControlError } from '#lib/api/mission-control-error.ts';
import type { TranscriptEntry } from '#lib/api/tasks/task-chat-contracts.ts';
import { ChatLineStoreSvelte } from '#lib/tasks/chat/chat-line-store.svelte.ts';
import { TaskChatSvelte } from '#lib/tasks/chat/task-chat.svelte.ts';
import { ChatHandStream } from '#lib/tasks/chat/__tests__/support/chat-hand-stream.ts';
import {
  ChatSamples,
  taskId,
  threadId,
} from '#lib/tasks/chat/__tests__/support/chat-samples.ts';
import { FakeChatBackend } from '#lib/tasks/chat/__tests__/support/fake-chat-backend.ts';

const { entry } = ChatSamples;
const otherTaskId = '10000000-0000-4000-8000-0000000000c2';

class Refusals {
  static of(code: string): MissionControlError {
    return new MissionControlError({
      path: 'api/tasks/x/messages/1',
      status: 409,
      code,
    });
  }
}

/** A chat holding one waiting message, following a stream the test publishes on. */
class Waiting {
  static chat() {
    const backend = new FakeChatBackend();
    backend.stored = [entry(1, 'owner')];
    const chat = new TaskChatSvelte({
      taskId,
      initial: [entry(1, 'owner')],
      reads: backend,
      writes: backend,
      task: () => null,
    });
    const stream = new ChatHandStream();
    chat.follow(stream);
    return { chat, backend, stream };
  }

  static line(chat: TaskChatSvelte): TranscriptEntry {
    const [line] = chat.entries;
    if (line === undefined) throw new Error('Wanted a held line, got none');
    return line;
  }

  static pending(chat: TaskChatSvelte): boolean {
    return ChatLineStoreSvelte.isWaiting(Waiting.line(chat));
  }
}

describe('TaskChatSvelte delivery', () => {
  it('holds an owner line as waiting until its delivery is announced for this chat', () => {
    const { chat, stream } = Waiting.chat();

    stream.publish('task.message-delivered', {
      taskId: otherTaskId,
      threadId,
      seqs: [1],
    });
    expect(Waiting.pending(chat)).toBe(true);

    stream.publish('task.message-delivered', { taskId, threadId, seqs: [1] });
    expect(Waiting.pending(chat)).toBe(false);
  });

  it('knows a sent line is delivered when the event beats the stored line', async () => {
    const { chat, stream } = Waiting.chat();

    stream.publish('task.message-delivered', { taskId, threadId, seqs: [2] });
    await chat.send('Now', [], { sendNow: true });

    expect(
      chat.entries.map((line) => ChatLineStoreSvelte.isWaiting(line)),
    ).toEqual([true, false]);
  });

  it('stays delivered when a later read still has the line waiting', async () => {
    const { chat, backend, stream } = Waiting.chat();
    backend.stored = [{ ...entry(1, 'owner'), text: 'Read again' }];
    stream.publish('task.message-delivered', { taskId, threadId, seqs: [1] });

    stream.publish('task.message-edited', { taskId, threadId, seq: 1 });

    await vi.waitFor(() => expect(Waiting.line(chat).text).toBe('Read again'));
    expect(Waiting.pending(chat)).toBe(false);
  });

  it('reads from the oldest waiting line when the stream opens, to catch a delivery it missed', async () => {
    const { chat, backend, stream } = Waiting.chat();
    backend.stored = [
      { ...entry(1, 'owner'), deliveredAt: '2026-12-05T10:01:00.000Z' },
    ];

    stream.open(true);

    await vi.waitFor(() => expect(Waiting.pending(chat)).toBe(false));
    expect(backend.readsAfter).toEqual([0]);
  });
});

describe('TaskChatSvelte.sendWaitingNow', () => {
  it('sends the line’s own text to be read now, and keeps it waiting until delivered', async () => {
    const { chat, backend } = Waiting.chat();

    await chat.sendWaitingNow(1);

    expect(backend.edited).toEqual([{ seq: 1, text: 'line 1', sendNow: true }]);
    expect(Waiting.pending(chat)).toBe(true);
  });

  it('sends the stored text, not an older one this chat still shows', async () => {
    const { chat, backend } = Waiting.chat();
    backend.stored = [{ ...entry(1, 'owner'), text: 'Newer elsewhere' }];

    await chat.sendWaitingNow(1);

    expect(backend.edited).toEqual([
      { seq: 1, text: 'Newer elsewhere', sendNow: true },
    ]);
    expect(backend.stored[0]?.text).toBe('Newer elsewhere');
    expect(Waiting.line(chat).text).toBe('Newer elsewhere');
  });

  it('sends nothing and says nothing when the stored line is already delivered', async () => {
    const { chat, backend } = Waiting.chat();
    backend.stored = [
      { ...entry(1, 'owner'), deliveredAt: '2026-12-05T10:01:00.000Z' },
    ];

    await chat.sendWaitingNow(1);

    expect(backend.edited).toEqual([]);
    expect(chat.refusalOf(1)).toBeNull();
    expect(Waiting.pending(chat)).toBe(false);
  });

  it('sends nothing when the line is no longer stored', async () => {
    const { chat, backend } = Waiting.chat();
    backend.stored = [];

    await chat.sendWaitingNow(1);

    expect(backend.edited).toEqual([]);
  });

  it('sends nothing and says why when the line can’t be read', async () => {
    const { chat, backend } = Waiting.chat();
    backend.failing = true;

    await chat.sendWaitingNow(1);

    expect(backend.edited).toEqual([]);
    expect(chat.refusalOf(1)).toContain('couldn’t reach Mission Control');
  });

  it('says nothing when the agent had already fetched the message', async () => {
    const { chat, backend } = Waiting.chat();
    backend.editRefused = Refusals.of('TASK_MESSAGE_ALREADY_TAKEN');

    await chat.sendWaitingNow(1);

    expect(chat.refusalOf(1)).toBeNull();
  });

  it('says why when it is refused for any other reason', async () => {
    const { chat, backend } = Waiting.chat();
    backend.editRefused = Refusals.of('TASK_ALREADY_ENDED');

    await chat.sendWaitingNow(1);

    expect(chat.refusalOf(1)).toContain('This chat has ended');
  });
});

describe('TaskChatSvelte editing', () => {
  it('saves new text without asking for it to be read now', async () => {
    const { chat, backend } = Waiting.chat();

    expect(await chat.edit(1, 'Better')).toBe(true);

    expect(backend.edited).toEqual([
      { seq: 1, text: 'Better', sendNow: false },
    ]);
    expect(Waiting.line(chat).text).toBe('Better');
  });

  it('shows the stored text and says why when the message was already taken', async () => {
    const { chat, backend } = Waiting.chat();
    backend.editRefused = Refusals.of('TASK_MESSAGE_ALREADY_TAKEN');

    expect(await chat.edit(1, 'Too late')).toBe(true);

    expect(Waiting.line(chat).text).toBe('line 1');
    expect(chat.refusalOf(1)).toBe(
      'The agent already has this message, so it was not changed.',
    );
  });

  it('keeps the edit open when Mission Control can’t be reached', async () => {
    const { chat, backend } = Waiting.chat();
    backend.editRefused = new TypeError('Failed to fetch');

    expect(await chat.edit(1, 'Lost')).toBe(false);

    expect(chat.refusalOf(1)).toContain('couldn’t reach Mission Control');
  });

  it('reads an edited line again when another tab changed it', async () => {
    const { chat, backend, stream } = Waiting.chat();
    backend.stored = [{ ...entry(1, 'owner'), text: 'Changed elsewhere' }];

    stream.publish('task.message-edited', { taskId, threadId, seq: 1 });

    await vi.waitFor(() =>
      expect(Waiting.line(chat).text).toBe('Changed elsewhere'),
    );
  });
});
