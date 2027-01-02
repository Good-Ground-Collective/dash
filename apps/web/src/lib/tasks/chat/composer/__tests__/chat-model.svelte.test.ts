import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { MissionControlError } from '#lib/api/mission-control-error.ts';
import {
  type ChatMessageSettings,
  type ChatTask,
  chatTaskSchema,
} from '#lib/api/tasks/task-chat-contracts.ts';
import { taskId } from '#lib/tasks/chat/__tests__/support/chat-samples.ts';
import { ChatTasks } from '#lib/tasks/chat/__tests__/support/chat-tasks.ts';
import { FakeChatBackend } from '#lib/tasks/chat/__tests__/support/fake-chat-backend.ts';
import { ChatModelSvelte } from '#lib/tasks/chat/composer/chat-model.svelte.ts';
import { TaskChatSvelte } from '#lib/tasks/chat/task-chat.svelte.ts';

const pagePropsSchema = z.object({ task: chatTaskSchema.nullable() });

/** A chat model over a task the test replaces as a page load would. */
class Page {
  task: ChatTask | null;
  readonly model = new ChatModelSvelte({ task: () => this.task });
  readonly carried: (ChatMessageSettings | undefined)[] = [];

  constructor(props: z.input<typeof pagePropsSchema>) {
    this.task = pagePropsSchema.parse(props).task;
  }

  send(meanwhile: () => void = () => undefined): Promise<void> {
    return this.model.carry(async (settings) => {
      this.carried.push(settings);
      meanwhile();
    });
  }
}

class Pages {
  static showing(extra: Partial<ChatTask> = {}): Page {
    return new Page({ task: ChatTasks.choosing(extra) });
  }
}

describe('ChatModelSvelte reads', () => {
  it('offers nothing without a chat task', () => {
    const { model } = new Page({ task: null });

    expect([model.supported, model.models, model.model, model.effort]).toEqual([
      false,
      [],
      null,
      null,
    ]);
    expect([model.chosen, model.inUse, model.effortLevels]).toEqual([
      null,
      null,
      [],
    ]);
  });

  it.each<[string, string | null, string | null]>([
    ['takes the default row when none is chosen', null, 'default'],
    ['takes the row with the chosen id', 'opus', 'opus'],
    ['takes no row for a model that is not listed', 'fable', null],
  ])('%s', (_title, stored, chosen) => {
    const { model } = Pages.showing({ model: stored });

    expect(model.chosen?.id ?? null).toBe(chosen);
  });

  it('holds the word default as no choice', () => {
    const { model } = Pages.showing({ model: 'default' });

    expect(model.model).toBeNull();
  });

  it.each<[string, string | null, string | null]>([
    ['finds the model in use by what it resolves to', 'claude-opus', 'opus'],
    ['prefers a row other than default', 'claude-sonnet', 'sonnet'],
    ['finds none for a model no row resolves to', 'claude-fable', null],
    ['finds none when the session names no model', null, null],
  ])('%s', (_title, currentModel, inUse) => {
    const { model } = Pages.showing({ currentModel });

    expect(model.inUse?.id ?? null).toBe(inUse);
  });

  it('lists the known effort levels of the chosen model, lowest first', () => {
    const { model } = Pages.showing({ model: 'opus' });

    expect(model.effortLevels).toEqual(['low', 'high', 'max']);
  });
});

describe('ChatModelSvelte picks', () => {
  it('shows a pick over what is stored straight away', () => {
    const { model } = Pages.showing({ model: 'opus', effort: 'low' });

    model.choose('sonnet');
    model.chooseEffort('medium');

    expect([model.model, model.effort]).toEqual(['sonnet', 'medium']);
  });

  it.each<[string, string, ChatMessageSettings]>([
    [
      'drops an effort the chosen model does not take',
      'haiku',
      { model: 'haiku', effort: null },
    ],
    ['keeps an effort the chosen model takes', 'opus', { model: 'opus' }],
  ])('%s', async (_title, picked, carried) => {
    const page = Pages.showing({ effort: 'high' });

    page.model.choose(picked);
    await page.send();

    expect(page.carried).toStrictEqual([carried]);
  });

  it('sends null for the default model', async () => {
    const page = Pages.showing({ model: 'opus' });

    page.model.choose('default');
    await page.send();

    expect(page.carried).toStrictEqual([{ model: null }]);
  });

  it('sends a pick that equals what is stored', async () => {
    const page = Pages.showing({ model: 'opus' });

    page.model.choose('opus');
    await page.send();

    expect(page.carried).toStrictEqual([{ model: 'opus' }]);
  });

  it('carries nothing while the bench takes no settings', async () => {
    const page = Pages.showing({ chatSettingsSupported: false });

    page.model.choose('opus');
    await page.send();

    expect(page.carried).toStrictEqual([undefined]);
  });
});

describe('ChatModelSvelte after sending', () => {
  it('shows what was sent until the chat task is loaded again', async () => {
    const page = Pages.showing();

    page.model.choose('opus');
    await page.send();
    expect(page.model.model).toBe('opus');

    page.task = ChatTasks.choosing({ model: 'sonnet' });

    expect(page.model.model).toBe('sonnet');
  });

  it('merges what successive sends over the same chat task took', async () => {
    const page = Pages.showing();

    page.model.choose('opus');
    await page.send();
    page.model.chooseEffort('max');
    await page.send();

    expect([page.model.model, page.model.effort]).toEqual(['opus', 'max']);
  });

  it('keeps a newer pick made while a message was on its way', async () => {
    const page = Pages.showing();

    page.model.choose('opus');
    await page.send(() => page.model.choose('haiku'));
    await page.send();

    expect(page.carried).toStrictEqual([{ model: 'opus' }, { model: 'haiku' }]);
  });

  it('shows the stored choice of a chat task loaded while the message was on its way', async () => {
    const page = Pages.showing();

    page.model.choose('opus');
    await page.send(() => {
      page.task = ChatTasks.choosing({ model: 'sonnet' });
    });

    expect(page.model.model).toBe('sonnet');
  });

  it('is unsupported after a refusal saying so, until the chat task is loaded again', async () => {
    const page = Pages.showing();
    const refusal = new MissionControlError({
      path: 'api/tasks/x/messages',
      status: 422,
      code: 'TASK_BENCH_NO_CHAT_SETTINGS',
    });
    page.model.choose('opus');

    await expect(page.model.carry(() => Promise.reject(refusal))).rejects.toBe(
      refusal,
    );
    expect(page.model.supported).toBe(false);

    page.task = ChatTasks.choosing();

    expect(page.model.supported).toBe(true);
    expect(page.model.model).toBe('opus');
  });
});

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
