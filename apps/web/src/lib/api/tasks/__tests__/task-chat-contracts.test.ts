import { describe, expect, it } from 'vitest';
import { chatTaskSchema } from '#lib/api/tasks/task-chat-contracts.ts';
import { ChatTasks } from '#lib/tasks/chat/__tests__/support/chat-tasks.ts';

describe('chatTaskSchema', () => {
  it('reads an older Mission Control’s chat as offering no choice', () => {
    expect(chatTaskSchema.parse(ChatTasks.OLDER_BODY)).toMatchObject({
      model: null,
      effort: null,
      chatSettingsSupported: false,
      models: [],
      currentModel: null,
    });
  });

  it('reads the choice, the offered models and an effort level it does not know', () => {
    const sent = ChatTasks.choosing({
      model: 'opus',
      effort: 'ultra',
      currentModel: 'claude-opus',
    });

    expect(chatTaskSchema.parse(sent)).toMatchObject({
      model: 'opus',
      effort: 'ultra',
      chatSettingsSupported: true,
      models: ChatTasks.MODELS,
      currentModel: 'claude-opus',
    });
  });
});
