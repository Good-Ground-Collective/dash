import { z } from 'zod';

import type { LiveEvents } from '#src/live/services/live-events/live-events.ts';
import type { ResearchThread, Task } from '#src/tasks/contracts/task.ts';
import {
  type TaskThreadUpdatedEvent,
  taskThreadUpdatedEventType,
  type TaskUpdatedEvent,
  taskUpdatedEventType,
} from '#src/tasks/contracts/task-live-events.ts';
import type { TaskChangeListener } from '#src/tasks/services/task-changes/task-changes.ts';

const publishedTaskLiveUpdatesPropsSchema = z.object({
  liveEvents: z.custom<LiveEvents>(),
});

/** Tells the task's owner, and no one else, that a task and its thread changed. The events carry ids and states only, so a question or an answer never travels on the stream. */
export class PublishedTaskLiveUpdates implements TaskChangeListener {
  private readonly liveEvents: LiveEvents;

  constructor(props: z.input<typeof publishedTaskLiveUpdatesPropsSchema>) {
    this.liveEvents =
      publishedTaskLiveUpdatesPropsSchema.parse(props).liveEvents;
  }

  async changed(task: Task, thread: ResearchThread): Promise<void> {
    const audience = { kind: 'person', userId: task.ownerUserId } as const;

    const updated: TaskUpdatedEvent = {
      taskId: task.id,
      threadId: task.threadId,
      state: task.state,
    };
    const threadUpdated: TaskThreadUpdatedEvent = {
      threadId: thread.id,
      status: thread.status,
      objectiveId: thread.scopeId,
    };

    this.liveEvents.publish({
      type: taskUpdatedEventType,
      audience,
      data: updated,
    });
    this.liveEvents.publish({
      type: taskThreadUpdatedEventType,
      audience,
      data: threadUpdated,
    });
  }

  async ended(): Promise<void> {}
}
