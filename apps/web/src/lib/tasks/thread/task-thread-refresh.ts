import type { SubmitFunction } from '$app/forms';
import { invalidate } from '$app/navigation';
import { TaskThreadDependencies } from '#lib/tasks/thread/task-thread-dependencies.ts';

/** Reading the thread page's data again, without the transcript. */
export class TaskThreadRefresh {
  /** Reads the thread again, and not the transcript. */
  static reload(): Promise<void> {
    return invalidate(TaskThreadDependencies.THREAD);
  }

  /**
   * For a form on the thread page: shows its outcome, then reads the thread again and not the
   * transcript.
   */
  static readonly submitted: SubmitFunction =
    () =>
    async ({ update }) => {
      await update({ refreshAll: false });
      await TaskThreadRefresh.reload();
    };
}
