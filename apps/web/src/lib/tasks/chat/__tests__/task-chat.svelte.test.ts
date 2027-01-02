import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MissionControlError } from '#lib/api/mission-control-error.ts';
import { TaskChatSvelte } from '#lib/tasks/chat/task-chat.svelte.ts';
import { ChatHandStream } from '#lib/tasks/chat/__tests__/support/chat-hand-stream.ts';
import {
  ChatSamples,
  taskId,
  threadId,
} from '#lib/tasks/chat/__tests__/support/chat-samples.ts';
import { FakeChatBackend } from '#lib/tasks/chat/__tests__/support/fake-chat-backend.ts';

const { entry } = ChatSamples;

class Chats {
  static of(props: {
    backend: FakeChatBackend;
    initial?: ReturnType<typeof entry>[];
  }): TaskChatSvelte {
    return new TaskChatSvelte({
      taskId,
      initial: props.initial ?? [],
      reads: props.backend,
      writes: props.backend,
      task: () => null,
    });
  }
}

describe('TaskChatSvelte lines', () => {
  it('lists the lines the page loaded with in order', () => {
    const chat = Chats.of({
      backend: new FakeChatBackend(),
      initial: [entry(2), entry(1, 'owner')],
    });

    expect(chat.entries.map(({ seq }) => seq)).toEqual([1, 2]);
  });

  it('reads only the lines stored after the last one it read, and keeps what it had when a read fails', async () => {
    const backend = new FakeChatBackend();
    backend.stored = [entry(1, 'owner'), entry(2)];
    const chat = Chats.of({ backend, initial: [entry(1, 'owner')] });

    await chat.refresh();
    expect(backend.readsAfter).toEqual([1]);
    expect(chat.entries.map(({ seq }) => seq)).toEqual([1, 2]);

    backend.failing = true;
    backend.stored.push(entry(3));
    await chat.refresh();
    expect(chat.entries.map(({ seq }) => seq)).toEqual([1, 2]);
  });
});

describe('TaskChatSvelte streaming', () => {
  it('shows streamed text of its own chat and replaces it when the stored line lands', async () => {
    const backend = new FakeChatBackend();
    const stream = new ChatHandStream();
    const chat = Chats.of({ backend });
    chat.follow(stream);

    stream.publish('task.text-delta', { taskId, threadId, text: 'Hel' });
    stream.publish('task.text-delta', { taskId, threadId, text: 'lo' });
    stream.publish('task.text-delta', {
      taskId: '10000000-0000-4000-8000-0000000000c2',
      threadId,
      text: 'elsewhere',
    });
    expect(chat.streaming).toBe('Hello');

    backend.stored = [{ ...entry(1), text: 'Hello there' }];
    stream.publish('task.transcript-updated', { taskId, threadId, seq: 1 });
    await vi.waitFor(() => expect(chat.entries).toHaveLength(1));

    expect(chat.streaming).toBe('');
  });

  it('keeps text streamed while the read was out when the stored line lands', async () => {
    const backend = new FakeChatBackend();
    const stream = new ChatHandStream();
    const chat = Chats.of({ backend });
    chat.follow(stream);
    const release = Promise.withResolvers<void>();
    backend.holdReads = release.promise;

    stream.publish('task.text-delta', { taskId, threadId, text: 'Hello' });
    backend.stored = [{ ...entry(1), text: 'Hello' }];
    stream.publish('task.transcript-updated', { taskId, threadId, seq: 1 });
    stream.publish('task.text-delta', { taskId, threadId, text: ' Next' });
    release.resolve();
    await vi.waitFor(() => expect(chat.entries).toHaveLength(1));

    expect(chat.streaming).toBe(' Next');
  });

  it('keeps the streamed text while only a tool line lands', async () => {
    const backend = new FakeChatBackend();
    const stream = new ChatHandStream();
    const chat = Chats.of({ backend });
    chat.follow(stream);

    stream.publish('task.text-delta', { taskId, threadId, text: 'Looking' });
    backend.stored = [entry(1, 'tool')];
    stream.publish('task.transcript-updated', { taskId, threadId, seq: 1 });
    await vi.waitFor(() => expect(chat.entries).toHaveLength(1));

    expect(chat.streaming).toBe('Looking');
  });
});

describe('TaskChatSvelte following the stream', () => {
  it('reads the transcript when the stream opens, and drops half-streamed text after a reconnect', async () => {
    const backend = new FakeChatBackend();
    const stream = new ChatHandStream();
    const chat = Chats.of({ backend });
    chat.follow(stream);

    stream.publish('task.text-delta', { taskId, threadId, text: 'Half' });
    backend.stored = [entry(1), entry(2)];
    stream.open(true);
    await vi.waitFor(() => expect(chat.entries).toHaveLength(2));

    expect(chat.streaming).toBe('');
  });
});

describe('TaskChatSvelte.send', () => {
  it('shows the message at once and leaves it as a stored line once taken', async () => {
    const backend = new FakeChatBackend();
    const chat = Chats.of({ backend });

    const taking = chat.send('Why is the build red?');
    expect(chat.unsent.map(({ text }) => text)).toEqual([
      'Why is the build red?',
    ]);

    expect(await taking).toBe(true);
    expect(chat.unsent).toEqual([]);
    expect(chat.entries.map(({ text }) => text)).toEqual([
      'Why is the build red?',
    ]);
  });

  it('sends a message to be read now only when asked to', async () => {
    const backend = new FakeChatBackend();
    const chat = Chats.of({ backend });

    await chat.send('After this step');
    await chat.send('Read this now', [], { sendNow: true });

    expect(backend.sentNow).toEqual([false, true]);
  });

  it('does not skip a line the agent wrote before the owner’s message was stored', async () => {
    const backend = new FakeChatBackend();
    backend.stored = [entry(1, 'owner')];
    const chat = Chats.of({ backend, initial: [entry(1, 'owner')] });
    backend.stored.push(entry(2));

    await chat.send('And another thing');
    await chat.refresh();

    expect(chat.entries.map(({ seq }) => seq)).toEqual([1, 2, 3]);
  });

  it('drops a refused message and says why', async () => {
    const backend = new FakeChatBackend();
    backend.refused = new MissionControlError({
      path: 'api/tasks/x/messages',
      status: 409,
      code: 'TASK_ALREADY_ENDED',
    });
    const chat = Chats.of({ backend });

    expect(await chat.send('Hello?')).toBe(false);

    expect(chat.unsent).toEqual([]);
    expect(chat.entries).toEqual([]);
    expect(chat.refusal).toBe(
      'This chat has ended, so it can’t take a message.',
    );
  });

  it('says Mission Control could not be reached for a network failure', async () => {
    const backend = new FakeChatBackend();
    backend.refused = new TypeError('Failed to fetch');
    const chat = Chats.of({ backend });

    await chat.send('Hello?');

    expect(chat.refusal).toContain('couldn’t reach Mission Control');
  });
});

const revoked: string[] = [];
let made = 0;

class Pictures {
  static of(name: string): File {
    return new File(['bytes'], name, { type: 'image/png' });
  }
}

beforeEach(() => {
  revoked.length = 0;
  made = 0;
  vi.spyOn(URL, 'createObjectURL').mockImplementation(
    () => `blob:sent-${String(++made)}`,
  );
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation((url) => {
    revoked.push(url);
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('TaskChatSvelte.send with images', () => {
  it('uploads each image, then sends the message with the returned ids', async () => {
    const backend = new FakeChatBackend();
    const chat = Chats.of({ backend });

    const taken = await chat.send('See these', [
      Pictures.of('a'),
      Pictures.of('b'),
    ]);

    expect(taken).toBe(true);
    expect(backend.uploaded).toHaveLength(2);
    expect(backend.sentWith).toEqual([['image-1', 'image-2']]);
    expect(chat.entries[0]?.imageIds).toEqual(['image-1', 'image-2']);
    expect(chat.imageUrl('image-1')).toBe('blob:sent-1');
  });

  it('keeps a message that holds the same image twice, with one address per attachment', async () => {
    const backend = new FakeChatBackend();
    backend.uploadsAs = 'same';
    const chat = Chats.of({ backend });

    const taken = await chat.send('Twice', [
      Pictures.of('a'),
      Pictures.of('a'),
    ]);

    expect(taken).toBe(true);
    expect(backend.sentWith).toEqual([['same', 'same']]);
    expect(chat.entries[0]?.imageIds).toEqual(['same', 'same']);
    expect(chat.entries[0]?.imageIds.map((id) => chat.imageUrl(id))).toEqual([
      'blob:sent-1',
      'blob:sent-1',
    ]);
    chat.release();
    expect(revoked.toSorted()).toEqual(['blob:sent-1', 'blob:sent-2']);
  });

  it('sends nothing when an image does not upload, and says why', async () => {
    const backend = new FakeChatBackend();
    backend.uploadRefused = new MissionControlError({
      path: 'api/tasks/x/images/y',
      status: 422,
      message: 'The image is over 5 MiB.',
    });
    const chat = Chats.of({ backend });

    const taken = await chat.send('See this', [Pictures.of('a')]);

    expect(taken).toBe(false);
    expect(backend.sentWith).toEqual([]);
    expect(chat.refusal).toContain('The image is over 5 MiB.');
    expect(chat.unsent).toEqual([]);
    expect(revoked).toEqual(['blob:sent-1']);
  });

  it('releases the addresses of the images it sent', async () => {
    const chat = Chats.of({ backend: new FakeChatBackend() });
    await chat.send('See this', [Pictures.of('a')]);

    chat.release();

    expect(revoked).toEqual(['blob:sent-1']);
    expect(chat.imageUrl('image-1')).toBe('https://mc.test/images/image-1');
  });
});
