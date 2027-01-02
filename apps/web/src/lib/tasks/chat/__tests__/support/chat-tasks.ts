import {
  type ChatModelOption,
  type ChatTask,
  chatTaskSchema,
} from '#lib/api/tasks/task-chat-contracts.ts';
import {
  taskId,
  threadId,
} from '#lib/tasks/chat/__tests__/support/chat-samples.ts';

/** Chat tasks as Mission Control serves them, with the models a chat might offer. */
export class ChatTasks {
  static readonly MODELS: readonly ChatModelOption[] = [
    {
      id: 'default',
      resolvedModel: 'claude-sonnet',
      name: 'Default',
      effortLevels: ['low', 'medium', 'high'],
    },
    {
      id: 'opus',
      resolvedModel: 'claude-opus',
      name: 'Opus',
      effortLevels: ['ultra', 'max', 'high', 'low'],
    },
    {
      id: 'sonnet',
      resolvedModel: 'claude-sonnet',
      name: 'Sonnet',
      effortLevels: ['low', 'medium', 'high'],
    },
    { id: 'haiku', name: '', effortLevels: [] },
  ];

  /** A chat task body from a Mission Control that says nothing of model, effort or bench support. */
  static readonly OLDER_BODY = {
    id: taskId,
    threadId,
    benchId: null,
    benchName: 'Studio Mac',
    kind: 'chat',
    question: 'Why is the importer slow?',
    state: 'running',
    failureReason: null,
    failureMessage: null,
    questionId: null,
    queuedAt: '2026-12-06T09:00:00.000Z',
    startedAt: null,
    endedAt: null,
    cancelRequestedAt: null,
    resultArtifactId: null,
    costUsd: null,
    interruptRequestedAt: null,
    imagesAvailable: true,
    openQuestions: [],
  };

  /** What an older Mission Control sends, with `extra` over it. */
  static of(extra: Partial<ChatTask> = {}): ChatTask {
    const older = chatTaskSchema.parse(ChatTasks.OLDER_BODY);
    return { ...older, ...extra };
  }

  /** A chat on a bench that takes settings and offers `MODELS`. */
  static choosing(extra: Partial<ChatTask> = {}): ChatTask {
    return ChatTasks.of({
      chatSettingsSupported: true,
      models: [...ChatTasks.MODELS],
      ...extra,
    });
  }
}
