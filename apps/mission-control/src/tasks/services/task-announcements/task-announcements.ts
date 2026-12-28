import { z } from 'zod';

import type { ResearchThread, Task } from '#src/tasks/contracts/task.ts';
import { taskOutcomeSchema } from '#src/tasks/definitions/task-states/task-states.ts';
import { ThreadNotFoundError } from '#src/tasks/errors.ts';
import type { TaskChanges } from '#src/tasks/services/task-changes/task-changes.ts';
import type { ResearchThreadRepository } from '#src/tasks/repositories/research-threads/research-thread-repository.ts';

const threadedTaskAnnouncementsPropsSchema = z.object({
  threads: z.custom<Pick<ResearchThreadRepository, 'find' | 'touch'>>(),
  changes: z.custom<TaskChanges>(),
});

export interface TaskAnnouncements {
  /** Records the thread's activity at `now` and tells the listeners the task changed, and also that it ended when it did. Call it once per change, after the change is stored. */
  announce(props: { task: Task; now: Date }): Promise<void>;
  /** Tells the listeners about a change to the thread alone: the task is the thread's latest. */
  announceThread(props: { task: Task; thread: ResearchThread }): Promise<void>;
}

/** The one place a task's changes are told to the listeners, so a member's calls, the bench's calls and the sweep all announce a change the same way. */
export class ThreadedTaskAnnouncements implements TaskAnnouncements {
  private readonly threads: Pick<ResearchThreadRepository, 'find' | 'touch'>;
  private readonly changes: TaskChanges;

  constructor(props: z.input<typeof threadedTaskAnnouncementsPropsSchema>) {
    const parsed = threadedTaskAnnouncementsPropsSchema.parse(props);
    this.threads = parsed.threads;
    this.changes = parsed.changes;
  }

  async announce(props: { task: Task; now: Date }): Promise<void> {
    await this.threads.touch({
      workspaceId: props.task.workspaceId,
      threadId: props.task.threadId,
      now: props.now,
    });
    const thread = await this.threads.find({
      workspaceId: props.task.workspaceId,
      threadId: props.task.threadId,
    });
    if (thread === null) {
      throw new ThreadNotFoundError({ threadId: props.task.threadId });
    }

    await this.changes.changed(props.task, thread);
    if (taskOutcomeSchema.safeParse(props.task.state).success) {
      await this.changes.ended(props.task);
    }
  }

  async announceThread(props: {
    task: Task;
    thread: ResearchThread;
  }): Promise<void> {
    await this.changes.changed(props.task, props.thread);
  }
}
