import { z } from 'zod';

import { InMemoryTaskWorld } from '#src/tasks/__tests__/support/in-memory-task-world.ts';
import { TaskQueueing } from '#src/tasks/__tests__/support/task-queueing.ts';
import type { ResearchThread, Task } from '#src/tasks/contracts/task.ts';

const queuedTaskAndThreadPropsSchema = z.object({
  task: z.custom<Task>(),
  thread: z.custom<ResearchThread>(),
});

/** A queued task of the founding workspace and its thread, for publishing what changed about them. */
export class QueuedTaskAndThread {
  readonly task: Task;
  readonly thread: ResearchThread;

  private constructor(props: z.input<typeof queuedTaskAndThreadPropsSchema>) {
    const parsed = queuedTaskAndThreadPropsSchema.parse(props);
    this.task = parsed.task;
    this.thread = parsed.thread;
  }

  static async queued(): Promise<QueuedTaskAndThread> {
    const world = new InMemoryTaskWorld();
    const task = await TaskQueueing.queue(world);
    const thread = await world.threads.find({
      workspaceId: task.workspaceId,
      threadId: task.threadId,
    });
    if (thread === null) {
      throw new TypeError(`No thread ${task.threadId} is stored.`);
    }
    return new QueuedTaskAndThread({ task, thread });
  }
}
