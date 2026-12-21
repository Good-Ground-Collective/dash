import type { ResearchThread, Task } from '#src/tasks/contracts/task.ts';
import type { TaskChangeListener } from '#src/tasks/services/task-changes/task-changes.ts';

/** A listener that keeps what it heard, for the tests to read. */
export class RecordedTaskChanges implements TaskChangeListener {
  readonly changes: {
    taskId: string;
    state: Task['state'];
    threadStatus: ResearchThread['status'];
  }[] = [];
  readonly endings: { taskId: string; state: Task['state'] }[] = [];

  async changed(task: Task, thread: ResearchThread): Promise<void> {
    this.changes.push({
      taskId: task.id,
      state: task.state,
      threadStatus: thread.status,
    });
  }

  async ended(task: Task): Promise<void> {
    this.endings.push({ taskId: task.id, state: task.state });
  }
}
