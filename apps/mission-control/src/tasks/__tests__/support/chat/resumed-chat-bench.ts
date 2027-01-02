import { z } from 'zod';

import { InProcessLiveEvents } from '#src/live/services/live-events/live-events.ts';
import { DrizzleAgentQuestionRepository } from '#src/questions/repositories/agent-questions/drizzle-agent-question-repository.ts';
import { CapableBenches } from '#src/tasks/__tests__/support/benches/capable-benches.ts';
import {
  foundingDesk,
  taskIds,
} from '#src/tasks/__tests__/support/task-fixtures.ts';
import { TaskQueueing } from '#src/tasks/__tests__/support/task-queueing.ts';
import type { TasksDatabase } from '#src/tasks/__tests__/support/tasks-database.ts';
import { StoredOwnedTaskChats } from '#src/tasks/chat/services/owned-task-chats/owned-task-chats.ts';
import { SessionTaskQuestions } from '#src/tasks/chat/services/task-questions/task-questions.ts';
import type { Task } from '#src/tasks/contracts/task.ts';
import type { ChatMessageSettings } from '#src/tasks/definitions/task-chat-settings/task-chat-settings.ts';
import { LeasedBenchTaskQueue } from '#src/tasks/services/bench-task-queue/bench-task-queue.ts';
import { ThreadedTaskAnnouncements } from '#src/tasks/services/task-announcements/task-announcements.ts';
import { ListenedTaskChanges } from '#src/tasks/services/task-changes/task-changes.ts';
import { PublishedTaskLiveUpdates } from '#src/tasks/services/task-live-updates/task-live-updates.ts';
import { StoredBenchSlots } from '#src/tasks/slots/services/bench-slots/bench-slots.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';
import { DrizzleWorkspaceRepository } from '#src/workspaces/repositories/workspaces/workspace-repository.ts';

const resumedChatBenchPropsSchema = z.object({
  store: z.custom<TasksDatabase>(),
});

/** Ada's desk bench, which takes chat settings, and her side of its chats, over the test Postgres. */
export class ResumedChatBench {
  private readonly store: TasksDatabase;
  private readonly queue: LeasedBenchTaskQueue;
  private readonly chats: StoredOwnedTaskChats;

  constructor(props: z.input<typeof resumedChatBenchPropsSchema>) {
    const { store } = resumedChatBenchPropsSchema.parse(props);
    this.store = store;
    const capabilities = new CapableBenches();
    capabilities.allowChat(taskIds.deskBench);
    capabilities.allowChatSettings(taskIds.deskBench);
    capabilities.allowPersonal(taskIds.deskBench);
    const announcements = new ThreadedTaskAnnouncements({
      threads: store.threads,
      changes: new ListenedTaskChanges(),
    });
    this.queue = new LeasedBenchTaskQueue({
      tasks: store.tasks,
      slots: new StoredBenchSlots({ repository: store.benchSlots }),
      benchSettings: store.benchSettings,
      announcements,
      messages: store.chatMessages,
      chatTasks: store.chatTasks,
      capabilities,
      ...store.claudeTokens.queueServices,
    });
    this.chats = new StoredOwnedTaskChats({
      tasks: store.tasks,
      chatTasks: store.chatTasks,
      transcript: store.transcript,
      messages: store.chatMessages,
      announcements,
      events: new PublishedTaskLiveUpdates({
        liveEvents: new InProcessLiveEvents(),
      }),
      questions: new SessionTaskQuestions({
        questions: new DrizzleAgentQuestionRepository({
          database: store.database,
        }),
      }),
      images: { check: async () => {} },
      workspaces: new DrizzleWorkspaceRepository({ database: store.database }),
      capabilities,
    });
  }

  /** Ada starts a chat, chooses `settings` with a message, and her bench claims it and reports it resumable. */
  async resumableChat(settings: ChatMessageSettings): Promise<Task> {
    const task = await TaskQueueing.queue(this.store, { kind: 'chat' });
    await this.say(task, settings);
    const { claimId } = await this.claim(task);
    await this.queue.update({
      ...foundingDesk,
      taskId: task.id,
      claimId,
      state: 'resumable',
      sessionId: 'session-1',
    });
    return task;
  }

  async say(task: Task, settings: ChatMessageSettings): Promise<void> {
    await this.chats.send({
      userId: taskIds.ada,
      workspaceId: foundingWorkspaceId,
      taskId: task.id,
      text: 'Carry on.',
      imageIds: [],
      sendNow: false,
      settings,
    });
  }

  /** What the bench is assigned when it claims the task. */
  async claim(task: Task) {
    const { payload } = await this.queue.claim({
      ...foundingDesk,
      taskId: task.id,
    });
    return payload;
  }
}
