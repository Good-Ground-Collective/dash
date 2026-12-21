import { DBOS } from '@dbos-inc/dbos-sdk';

import type { ResearchThread, Task } from '#src/tasks/contracts/task.ts';

/** Hears of every change to a task, so live events and open permission prompts follow tasks without the task services knowing about either. */
export interface TaskChangeListener {
  /** The task changed state, or its thread did, and `thread` is the thread as it now stands. */
  changed(task: Task, thread: ResearchThread): Promise<void>;
  /** The task ended as `done`, `failed` or `cancelled`. Heard after `changed` for the same ending. */
  ended(task: Task): Promise<void>;
}

export interface TaskChanges extends TaskChangeListener {
  /** Adds a listener to hear every change from now on. */
  listen(listener: TaskChangeListener): void;
}

/** Tells each listener in turn, in the order they were added. A listener that fails is logged and the rest still hear. */
export class ListenedTaskChanges implements TaskChanges {
  private readonly listeners: TaskChangeListener[] = [];

  listen(listener: TaskChangeListener): void {
    this.listeners.push(listener);
  }

  async changed(task: Task, thread: ResearchThread): Promise<void> {
    for (const listener of this.listeners) {
      try {
        await listener.changed(task, thread);
      } catch (error) {
        DBOS.logger.warn(
          `A task listener failed on a change to task ${task.id}: ${String(error)}`,
        );
      }
    }
  }

  async ended(task: Task): Promise<void> {
    for (const listener of this.listeners) {
      try {
        await listener.ended(task);
      } catch (error) {
        DBOS.logger.warn(
          `A task listener failed on the end of task ${task.id}: ${String(error)}`,
        );
      }
    }
  }
}
